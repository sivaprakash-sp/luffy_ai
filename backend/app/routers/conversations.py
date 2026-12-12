from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pymongo import DESCENDING
from pymongo.database import Database
from ..database import get_db
from ..middleware.auth import get_current_user
from ..models.schemas import (
    AuthenticatedUser,
    ConversationCreateRequest,
    ConversationResponse,
    ConversationUpdateRequest,
    MessageResponse,
)
from ..services.analytics_tracker import parse_object_id, record_usage_event, serialize_doc, utc_now

router = APIRouter(prefix="/api/conversations", tags=["Conversations"])


def _get_owned_conversation(db: Database, conversation_id: str, uid: str) -> dict:
    oid = parse_object_id(conversation_id)
    if oid is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    doc = db["Conversations"].find_one({"_id": oid, "firebase_uid": uid})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    return doc


@router.get("", response_model=List[ConversationResponse])
def list_conversations(
    q: Optional[str] = Query(default=None),
    pinned: Optional[bool] = Query(default=None),
    favourite: Optional[bool] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=200),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """List conversations belonging to the authenticated user with optional filters."""
    query: dict = {"firebase_uid": current_user.uid}
    if pinned is not None:
        query["is_pinned"] = pinned
    if favourite is not None:
        query["is_favourite"] = favourite
    if q:
        query["$or"] = [
            {"title": {"$regex": q, "$options": "i"}},
            {"topic": {"$regex": q, "$options": "i"}},
            {"last_message_preview": {"$regex": q, "$options": "i"}},
        ]

    cursor = (
        db["Conversations"]
        .find(query)
        .sort([("is_pinned", DESCENDING), ("updated_at", DESCENDING)])
        .limit(limit)
    )
    return [ConversationResponse(**serialize_doc(doc)) for doc in cursor]


@router.post("", response_model=ConversationResponse, status_code=status.HTTP_201_CREATED)
def create_conversation(
    payload: ConversationCreateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Create a new conversation owned by the authenticated user."""
    now = utc_now()
    doc = {
        "firebase_uid": current_user.uid,
        "title": (payload.title or "New Conversation").strip(),
        "tool_id": payload.tool_id or "general",
        "topic": payload.topic or "General",
        "is_pinned": False,
        "is_favourite": False,
        "last_message_preview": "",
        "message_count": 0,
        "created_at": now,
        "updated_at": now,
    }
    res = db["Conversations"].insert_one(doc)
    doc["_id"] = res.inserted_id
    record_usage_event(
        db,
        uid=current_user.uid,
        topic=doc["topic"],
        tool_id=doc["tool_id"],
        messages_delta=0,
        conversations_delta=1,
    )
    return ConversationResponse(**serialize_doc(doc))


@router.get("/{conversation_id}", response_model=ConversationResponse)
def get_conversation(
    conversation_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    doc = _get_owned_conversation(db, conversation_id, current_user.uid)
    return ConversationResponse(**serialize_doc(doc))


@router.patch("/{conversation_id}", response_model=ConversationResponse)
def update_conversation(
    conversation_id: str,
    payload: ConversationUpdateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Rename, pin/unpin, or favourite/unfavourite a conversation."""
    doc = _get_owned_conversation(db, conversation_id, current_user.uid)
    updates: dict = {"updated_at": utc_now()}
    if payload.title is not None:
        updates["title"] = payload.title.strip()
    if payload.is_pinned is not None:
        updates["is_pinned"] = payload.is_pinned
    if payload.is_favourite is not None:
        updates["is_favourite"] = payload.is_favourite
    if payload.topic is not None:
        updates["topic"] = payload.topic.strip()

    db["Conversations"].update_one({"_id": doc["_id"]}, {"$set": updates})
    updated = db["Conversations"].find_one({"_id": doc["_id"]})
    return ConversationResponse(**serialize_doc(updated))


@router.delete("/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_conversation(
    conversation_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Delete a conversation and all its messages."""
    doc = _get_owned_conversation(db, conversation_id, current_user.uid)
    db["Messages"].delete_many({"conversation_id": conversation_id, "firebase_uid": current_user.uid})
    db["Conversations"].delete_one({"_id": doc["_id"]})
    return None


@router.get("/{conversation_id}/messages", response_model=List[MessageResponse])
def list_messages(
    conversation_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Return ordered messages for a conversation owned by the current user."""
    _get_owned_conversation(db, conversation_id, current_user.uid)
    cursor = db["Messages"].find({"conversation_id": conversation_id, "firebase_uid": current_user.uid}).sort("created_at", 1)
    return [MessageResponse(**serialize_doc(m)) for m in cursor]
