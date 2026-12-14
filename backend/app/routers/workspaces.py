import re
from collections import defaultdict
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from fastapi.concurrency import run_in_threadpool
from fastapi.encoders import jsonable_encoder
from pymongo import ASCENDING, DESCENDING
from pymongo.database import Database
from ..database import get_db
from ..middleware.auth import get_current_user, lookup_firebase_user_by_email, verify_firebase_token
from ..models.schemas import (
    ActivityHistoryResponse,
    AuthenticatedUser,
    InvitationResponse,
    SharedMessageCreateRequest,
    SharedMessageResponse,
    WorkspaceCreateRequest,
    WorkspaceInviteRequest,
    WorkspaceMemberResponse,
    WorkspaceResponse,
)
from ..services.analytics_tracker import parse_object_id, record_usage_event, serialize_doc, utc_now
from ..services.gemini_service import GeminiService, get_gemini_service

router = APIRouter(tags=["Collaborators & Workspaces"])


class WorkspaceConnectionManager:
    """In-memory WebSocket connection hub keyed by workspace_id for real-time collaboration."""

    def __init__(self) -> None:
        self.active: Dict[str, List[Dict[str, Any]]] = defaultdict(list)

    async def connect(self, workspace_id: str, websocket: WebSocket, uid: str) -> None:
        await websocket.accept()
        self.active[workspace_id].append({"ws": websocket, "uid": uid})

    def disconnect(self, workspace_id: str, websocket: WebSocket) -> None:
        conns = self.active.get(workspace_id, [])
        self.active[workspace_id] = [c for c in conns if c["ws"] is not websocket]
        if not self.active[workspace_id] and workspace_id in self.active:
            del self.active[workspace_id]

    async def broadcast(self, workspace_id: str, payload: Dict[str, Any]) -> None:
        encoded = jsonable_encoder(payload)
        dead: List[WebSocket] = []
        for item in list(self.active.get(workspace_id, [])):
            ws: WebSocket = item["ws"]
            try:
                await ws.send_json(encoded)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(workspace_id, ws)


ws_manager = WorkspaceConnectionManager()


def _get_workspace_or_404(db: Database, workspace_id: str) -> dict:
    oid = parse_object_id(workspace_id)
    if oid is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workspace not found.")
    ws_doc = db["Workspaces"].find_one({"_id": oid})
    if not ws_doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workspace not found.")
    return ws_doc


def _require_membership(db: Database, workspace_id: str, uid: str) -> dict:
    member = db["WorkspaceMembers"].find_one({"workspace_id": workspace_id, "user_id": uid})
    if not member:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a member of this collaborative workspace.",
        )
    return member


def _require_admin(db: Database, workspace_id: str, uid: str) -> dict:
    member = _require_membership(db, workspace_id, uid)
    if member.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only workspace admins can perform this action.",
        )
    return member


def _log_activity(
    db: Database,
    workspace_id: str,
    actor_uid: str,
    actor_email: str,
    actor_name: str,
    action_type: str,
    summary: str,
) -> dict:
    doc = {
        "workspace_id": workspace_id,
        "actor_uid": actor_uid,
        "actor_email": actor_email,
        "actor_name": actor_name,
        "action_type": action_type,
        "summary": summary,
        "created_at": utc_now(),
    }
    res = db["ActivityHistory"].insert_one(doc)
    doc["_id"] = res.inserted_id
    return serialize_doc(doc)


def _format_workspace(db: Database, ws_doc: dict, role: str) -> WorkspaceResponse:
    ws_id = str(ws_doc["_id"])
    count = db["WorkspaceMembers"].count_documents({"workspace_id": ws_id})
    data = serialize_doc(ws_doc)
    data["role"] = role
    data["member_count"] = count
    return WorkspaceResponse(**data)


def _resolve_user_identity(db: Database, current_user: AuthenticatedUser) -> tuple[str, str, Optional[str]]:
    profile = db["Users"].find_one({"firebase_uid": current_user.uid})
    name = (
        (profile or {}).get("display_name")
        or current_user.name
        or (current_user.email.split("@")[0] if current_user.email else "Luffy User")
    )
    email = (profile or {}).get("email") or current_user.email or ""
    photo = (profile or {}).get("photo_url") or current_user.picture
    return email, name, photo


def _process_shared_turn(
    db: Database,
    gemini: GeminiService,
    ws_doc: dict,
    member_doc: dict,
    user: AuthenticatedUser,
    content: str,
    mode: str,
) -> tuple[dict, dict, dict]:
    workspace_id = str(ws_doc["_id"])
    email, name, _ = _resolve_user_identity(db, user)
    now = utc_now()

    user_msg = {
        "workspace_id": workspace_id,
        "sender_uid": user.uid,
        "sender_email": email,
        "sender_name": name,
        "sender_role": member_doc.get("role", "member"),
        "role": "user",
        "mode": mode,
        "content": content.strip(),
        "model": None,
        "created_at": now,
    }
    user_res = db["SharedMessages"].insert_one(user_msg)
    user_msg["_id"] = user_res.inserted_id

    history_docs = list(
        db["SharedMessages"]
        .find({"workspace_id": workspace_id, "_id": {"$ne": user_msg["_id"]}})
        .sort("created_at", DESCENDING)
        .limit(20)
    )
    history_docs.reverse()
    formatted_history = []
    for h in history_docs:
        txt = h.get("content", "")
        if h.get("role") == "user":
            sender = h.get("sender_name") or "Member"
            txt = f"[{sender}]: {txt}"
        formatted_history.append({"role": h.get("role", "user"), "content": txt})

    tool_id = "grammar-practice" if mode == "grammar" else "general"
    prompt_with_author = f"[{name} ({member_doc.get('role', 'member')})]: {content.strip()}"

    try:
        ai_text = gemini.generate_reply(
            history=formatted_history,
            message=prompt_with_author,
            tool_id=tool_id,
        )
    except Exception as exc:
        db["SharedMessages"].delete_one({"_id": user_msg["_id"]})
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Gemini API error in shared chat: {exc}",
        ) from exc

    ai_msg = {
        "workspace_id": workspace_id,
        "sender_uid": "luffy-ai",
        "sender_email": "assistant@luffy.ai",
        "sender_name": "Luffy AI (Grammar Coach)" if mode == "grammar" else "Luffy AI",
        "sender_role": "assistant",
        "role": "assistant",
        "mode": mode,
        "content": ai_text,
        "model": gemini.model,
        "created_at": utc_now(),
    }
    ai_res = db["SharedMessages"].insert_one(ai_msg)
    ai_msg["_id"] = ai_res.inserted_id

    db["Workspaces"].update_one({"_id": ws_doc["_id"]}, {"$set": {"updated_at": utc_now()}})
    act = _log_activity(
        db,
        workspace_id=workspace_id,
        actor_uid=user.uid,
        actor_email=email,
        actor_name=name,
        action_type="grammar_practice" if mode == "grammar" else "shared_message",
        summary=f"{name} asked in {'Grammar Practice' if mode == 'grammar' else 'Shared Chat'}: {content.strip()[:80]}",
    )
    record_usage_event(
        db,
        uid=user.uid,
        topic="Writing & Research" if mode == "grammar" else "Collaboration",
        tool_id="collaborators",
        messages_delta=2,
        conversations_delta=0,
    )

    return serialize_doc(user_msg), serialize_doc(ai_msg), act


@router.post("/api/workspaces", response_model=WorkspaceResponse, status_code=status.HTTP_201_CREATED)
def create_workspace(
    payload: WorkspaceCreateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Create a new shared collaborative workspace and assign creator as Admin."""
    now = utc_now()
    email, name, photo = _resolve_user_identity(db, current_user)
    ws_doc = {
        "name": payload.name.strip(),
        "description": payload.description.strip(),
        "mode": payload.mode,
        "owner_uid": current_user.uid,
        "owner_email": email,
        "owner_name": name,
        "created_at": now,
        "updated_at": now,
    }
    res = db["Workspaces"].insert_one(ws_doc)
    ws_doc["_id"] = res.inserted_id
    ws_id = str(res.inserted_id)

    db["WorkspaceMembers"].insert_one(
        {
            "workspace_id": ws_id,
            "user_id": current_user.uid,
            "email": email,
            "display_name": name,
            "photo_url": photo,
            "role": "admin",
            "joined_at": now,
        }
    )

    _log_activity(
        db,
        workspace_id=ws_id,
        actor_uid=current_user.uid,
        actor_email=email,
        actor_name=name,
        action_type="workspace_created",
        summary=f"{name} created workspace '{ws_doc['name']}'",
    )

    return _format_workspace(db, ws_doc, role="admin")


@router.get("/api/workspaces", response_model=List[WorkspaceResponse])
def list_workspaces(
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """List all collaborative workspaces where the authenticated user is a member."""
    memberships = list(db["WorkspaceMembers"].find({"user_id": current_user.uid}))
    if not memberships:
        return []

    role_by_ws = {m["workspace_id"]: m.get("role", "member") for m in memberships}
    oid_list = [oid for oid in (parse_object_id(wid) for wid in role_by_ws.keys()) if oid is not None]
    workspaces = list(db["Workspaces"].find({"_id": {"$in": oid_list}}).sort("updated_at", DESCENDING))
    return [_format_workspace(db, ws, role=role_by_ws.get(str(ws["_id"]), "member")) for ws in workspaces]


@router.get("/api/invitations", response_model=List[InvitationResponse])
def list_my_invitations(
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """List pending workspace invitations addressed to the current user's email."""
    email = (current_user.email or "").strip().lower()
    if not email:
        profile = db["Users"].find_one({"firebase_uid": current_user.uid}) or {}
        email = (profile.get("email") or "").strip().lower()

    or_clauses: List[Dict[str, Any]] = [{"invitee_uid": current_user.uid}]
    if email:
        or_clauses.append({"invitee_email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}})

    cursor = (
        db["Invitations"]
        .find({"$or": or_clauses, "status": "pending"})
        .sort("created_at", DESCENDING)
    )
    return [InvitationResponse(**serialize_doc(doc)) for doc in cursor]


@router.post("/api/workspaces/{workspace_id}/invite", response_model=InvitationResponse, status_code=status.HTTP_201_CREATED)
def invite_member(
    workspace_id: str,
    payload: WorkspaceInviteRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Admin-only: invite another registered user to the workspace by email."""
    ws_doc = _get_workspace_or_404(db, workspace_id)
    _require_admin(db, workspace_id, current_user.uid)

    target_email = payload.email.strip().lower()
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", target_email):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter a valid email address.")

    inviter_email, inviter_name, _ = _resolve_user_identity(db, current_user)
    if inviter_email and target_email == inviter_email.strip().lower():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You are already an admin of this workspace.")

    registered_user = db["Users"].find_one(
        {"email": {"$regex": f"^{re.escape(target_email)}$", "$options": "i"}}
    )
    if not registered_user:
        fb_user = lookup_firebase_user_by_email(target_email)
        if fb_user:
            now = utc_now()
            registered_user = {
                "firebase_uid": fb_user.uid,
                "email": fb_user.email.lower(),
                "display_name": fb_user.name,
                "photo_url": fb_user.picture,
                "plan": "Pro",
                "bio": "",
                "created_at": now,
                "updated_at": now,
                "last_login_at": now,
            }
            db["Users"].update_one(
                {"firebase_uid": fb_user.uid},
                {"$setOnInsert": registered_user},
                upsert=True,
            )
            registered_user = db["Users"].find_one({"firebase_uid": fb_user.uid})

    if not registered_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=(
                f"No registered Luffy AI user found for '{target_email}'. "
                "Check the exact registered email (e.g., @gmail.com vs @mail.com) or ask them to sign up first."
            ),
        )

    existing_member = db["WorkspaceMembers"].find_one(
        {"workspace_id": workspace_id, "user_id": registered_user["firebase_uid"]}
    )
    if existing_member:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This user is already a workspace member.")

    existing_invite = db["Invitations"].find_one(
        {
            "workspace_id": workspace_id,
            "invitee_email": {"$regex": f"^{re.escape(target_email)}$", "$options": "i"},
            "status": "pending",
        }
    )
    if existing_invite:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A pending invitation already exists for this email.")

    inv_doc = {
        "workspace_id": workspace_id,
        "workspace_name": ws_doc["name"],
        "inviter_uid": current_user.uid,
        "inviter_email": inviter_email,
        "inviter_name": inviter_name,
        "invitee_email": registered_user.get("email", target_email).lower(),
        "invitee_uid": registered_user["firebase_uid"],
        "status": "pending",
        "created_at": utc_now(),
        "responded_at": None,
    }
    res = db["Invitations"].insert_one(inv_doc)
    inv_doc["_id"] = res.inserted_id

    _log_activity(
        db,
        workspace_id=workspace_id,
        actor_uid=current_user.uid,
        actor_email=inviter_email,
        actor_name=inviter_name,
        action_type="member_invited",
        summary=f"{inviter_name} invited {inv_doc['invitee_email']}",
    )
    return InvitationResponse(**serialize_doc(inv_doc))


@router.post("/api/invitations/{invitation_id}/accept", response_model=InvitationResponse)
async def accept_invitation(
    invitation_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Accept a pending workspace invitation and join as a Member."""
    oid = parse_object_id(invitation_id)
    if oid is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation not found.")
    inv = db["Invitations"].find_one({"_id": oid})
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation not found.")

    email, name, photo = _resolve_user_identity(db, current_user)
    if inv["invitee_email"].lower() != email.strip().lower() and inv.get("invitee_uid") != current_user.uid:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This invitation belongs to another user.")
    if inv["status"] != "pending":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invitation already {inv['status']}.")

    now = utc_now()
    db["Invitations"].update_one({"_id": oid}, {"$set": {"status": "accepted", "responded_at": now}})
    db["WorkspaceMembers"].update_one(
        {"workspace_id": inv["workspace_id"], "user_id": current_user.uid},
        {
            "$setOnInsert": {
                "workspace_id": inv["workspace_id"],
                "user_id": current_user.uid,
                "email": email,
                "display_name": name,
                "photo_url": photo,
                "role": "member",
                "joined_at": now,
            }
        },
        upsert=True,
    )
    ws_oid = parse_object_id(inv["workspace_id"])
    if ws_oid:
        db["Workspaces"].update_one({"_id": ws_oid}, {"$set": {"updated_at": now}})

    act = _log_activity(
        db,
        workspace_id=inv["workspace_id"],
        actor_uid=current_user.uid,
        actor_email=email,
        actor_name=name,
        action_type="member_joined",
        summary=f"{name} joined the workspace",
    )
    await ws_manager.broadcast(
        inv["workspace_id"],
        {"type": "member_joined", "user_id": current_user.uid, "activity": act},
    )

    updated = db["Invitations"].find_one({"_id": oid})
    return InvitationResponse(**serialize_doc(updated))


@router.post("/api/invitations/{invitation_id}/reject", response_model=InvitationResponse)
def reject_invitation(
    invitation_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Reject a pending workspace invitation."""
    oid = parse_object_id(invitation_id)
    if oid is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation not found.")
    inv = db["Invitations"].find_one({"_id": oid})
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation not found.")

    email, name, _ = _resolve_user_identity(db, current_user)
    if inv["invitee_email"].lower() != email.strip().lower() and inv.get("invitee_uid") != current_user.uid:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This invitation belongs to another user.")
    if inv["status"] != "pending":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invitation already {inv['status']}.")

    now = utc_now()
    db["Invitations"].update_one({"_id": oid}, {"$set": {"status": "rejected", "responded_at": now}})
    _log_activity(
        db,
        workspace_id=inv["workspace_id"],
        actor_uid=current_user.uid,
        actor_email=email,
        actor_name=name,
        action_type="invitation_rejected",
        summary=f"{email} declined the invitation",
    )
    updated = db["Invitations"].find_one({"_id": oid})
    return InvitationResponse(**serialize_doc(updated))


@router.get("/api/workspaces/{workspace_id}/members", response_model=List[WorkspaceMemberResponse])
def list_workspace_members(
    workspace_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """List all members and their Admin/Member roles for a workspace."""
    _get_workspace_or_404(db, workspace_id)
    _require_membership(db, workspace_id, current_user.uid)
    cursor = db["WorkspaceMembers"].find({"workspace_id": workspace_id}).sort("joined_at", ASCENDING)
    return [WorkspaceMemberResponse(**serialize_doc(doc)) for doc in cursor]


@router.delete("/api/workspaces/{workspace_id}/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_workspace_member(
    workspace_id: str,
    user_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Admin-only: remove a member from the workspace."""
    ws_doc = _get_workspace_or_404(db, workspace_id)
    _require_admin(db, workspace_id, current_user.uid)

    if user_id == ws_doc.get("owner_uid"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Workspace owner cannot be removed.")

    target = db["WorkspaceMembers"].find_one({"workspace_id": workspace_id, "user_id": user_id})
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found in workspace.")

    db["WorkspaceMembers"].delete_one({"_id": target["_id"]})
    actor_email, actor_name, _ = _resolve_user_identity(db, current_user)
    act = _log_activity(
        db,
        workspace_id=workspace_id,
        actor_uid=current_user.uid,
        actor_email=actor_email,
        actor_name=actor_name,
        action_type="member_removed",
        summary=f"{actor_name} removed {target.get('display_name') or target.get('email')}",
    )
    await ws_manager.broadcast(
        workspace_id,
        {"type": "member_removed", "user_id": user_id, "activity": act},
    )


@router.get("/api/workspaces/{workspace_id}/messages", response_model=List[SharedMessageResponse])
def list_workspace_messages(
    workspace_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Retrieve chronological shared conversation messages for a workspace."""
    _get_workspace_or_404(db, workspace_id)
    _require_membership(db, workspace_id, current_user.uid)
    cursor = db["SharedMessages"].find({"workspace_id": workspace_id}).sort("created_at", ASCENDING)
    return [SharedMessageResponse(**serialize_doc(doc)) for doc in cursor]


@router.post("/api/workspaces/{workspace_id}/messages", status_code=status.HTTP_201_CREATED)
async def send_workspace_message(
    workspace_id: str,
    payload: SharedMessageCreateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
    gemini: GeminiService = Depends(get_gemini_service),
):
    """Send a shared chat or grammar-practice message via REST and broadcast to WebSocket peers."""
    ws_doc = _get_workspace_or_404(db, workspace_id)
    member_doc = _require_membership(db, workspace_id, current_user.uid)
    mode = payload.mode or ws_doc.get("mode", "general")

    user_msg, ai_msg, act = await run_in_threadpool(
        _process_shared_turn,
        db,
        gemini,
        ws_doc,
        member_doc,
        current_user,
        payload.content,
        mode,
    )

    await ws_manager.broadcast(
        workspace_id,
        {"type": "message_created", "user_message": user_msg, "assistant_message": ai_msg, "activity": act},
    )
    return {"user_message": user_msg, "assistant_message": ai_msg, "activity": act}


@router.get("/api/workspaces/{workspace_id}/activity", response_model=List[ActivityHistoryResponse])
def list_workspace_activity(
    workspace_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Return workspace activity history (joins, invites, removals, messages, AI responses)."""
    _get_workspace_or_404(db, workspace_id)
    _require_membership(db, workspace_id, current_user.uid)
    cursor = db["ActivityHistory"].find({"workspace_id": workspace_id}).sort("created_at", DESCENDING).limit(100)
    return [ActivityHistoryResponse(**serialize_doc(doc)) for doc in cursor]


@router.websocket("/api/ws/workspaces/{workspace_id}")
async def workspace_websocket(
    websocket: WebSocket,
    workspace_id: str,
    token: str = Query(default=""),
):
    """Real-time WebSocket endpoint synchronizing shared chat messages and Gemini AI replies."""
    if not token:
        await websocket.close(code=4401, reason="Authentication token required")
        return

    try:
        user = verify_firebase_token(token)
        db = get_db()
        ws_doc = _get_workspace_or_404(db, workspace_id)
        member_doc = _require_membership(db, workspace_id, user.uid)
    except HTTPException as exc:
        await websocket.close(code=4403 if exc.status_code == 403 else 4401, reason=exc.detail)
        return
    except Exception:
        await websocket.close(code=1011, reason="Workspace connection error")
        return

    await ws_manager.connect(workspace_id, websocket, user.uid)
    _, sender_name, _ = _resolve_user_identity(db, user)
    gemini = get_gemini_service()

    try:
        await websocket.send_json({"type": "connected", "workspace_id": workspace_id, "user_id": user.uid})
        while True:
            data = await websocket.receive_json()
            evt_type = data.get("type")
            if evt_type == "ping":
                await websocket.send_json({"type": "pong"})
                continue

            if evt_type == "chat_message":
                content = (data.get("content") or "").strip()
                if not content:
                    continue
                mode = data.get("mode") if data.get("mode") in ("general", "grammar") else ws_doc.get("mode", "general")

                await ws_manager.broadcast(
                    workspace_id,
                    {"type": "typing", "sender_name": sender_name, "is_ai": True},
                )

                try:
                    user_msg, ai_msg, act = await run_in_threadpool(
                        _process_shared_turn,
                        db,
                        gemini,
                        ws_doc,
                        member_doc,
                        user,
                        content,
                        mode,
                    )
                    await ws_manager.broadcast(
                        workspace_id,
                        {
                            "type": "message_created",
                            "user_message": user_msg,
                            "assistant_message": ai_msg,
                            "activity": act,
                        },
                    )
                except HTTPException as exc:
                    await websocket.send_json({"type": "error", "detail": exc.detail})
    except WebSocketDisconnect:
        ws_manager.disconnect(workspace_id, websocket)
    except Exception:
        ws_manager.disconnect(workspace_id, websocket)
