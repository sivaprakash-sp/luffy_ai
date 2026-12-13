import json
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import StreamingResponse
from pymongo.database import Database
from ..config import get_settings
from ..database import get_db
from ..middleware.auth import get_current_user
from ..models.schemas import (
    AuthenticatedUser,
    MessageFeedbackRequest,
    MessageResponse,
    SendMessageRequest,
)
from ..services.analytics_tracker import parse_object_id, record_usage_event, serialize_doc, utc_now
from ..services.file_parser import extract_file_content
from ..services.gemini_service import GeminiService, classify_topic, get_gemini_service

router = APIRouter(prefix="/api/chat", tags=["Chat"])


def _ensure_conversation(db: Database, conversation_id: str, uid: str) -> dict:
    oid = parse_object_id(conversation_id)
    if oid is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    conv = db["Conversations"].find_one({"_id": oid, "firebase_uid": uid})
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    return conv


def _load_history(db: Database, conversation_id: str, uid: str, limit: int = 24) -> List[Dict[str, Any]]:
    cursor = (
        db["Messages"]
        .find({"conversation_id": conversation_id, "firebase_uid": uid})
        .sort("created_at", -1)
        .limit(limit)
    )
    docs = list(cursor)
    docs.reverse()
    return docs


def _derive_title(content: str) -> str:
    clean = " ".join((content or "").strip().split())
    if not clean:
        return "New Conversation"
    return clean[:58] + ("..." if len(clean) > 58 else "")


def _save_message_pair_updates(
    db: Database,
    conv: dict,
    uid: str,
    user_content: str,
    assistant_content: str,
    tool_id: str,
    model_name: str,
    attachments_meta: List[Dict[str, Any]],
) -> tuple:
    now = utc_now()
    conv_id = str(conv["_id"])
    user_doc = {
        "conversation_id": conv_id,
        "firebase_uid": uid,
        "role": "user",
        "content": user_content,
        "attachments": attachments_meta,
        "feedback": None,
        "model": None,
        "created_at": now,
    }
    user_res = db["Messages"].insert_one(user_doc)
    user_doc["_id"] = user_res.inserted_id

    ai_now = utc_now()
    ai_doc = {
        "conversation_id": conv_id,
        "firebase_uid": uid,
        "role": "assistant",
        "content": assistant_content,
        "attachments": [],
        "feedback": None,
        "model": model_name,
        "created_at": ai_now,
    }
    ai_res = db["Messages"].insert_one(ai_doc)
    ai_doc["_id"] = ai_res.inserted_id

    topic = classify_topic(user_content, tool_id=tool_id)
    new_title = conv.get("title") or "New Conversation"
    if new_title in ("New Conversation", "Untitled Chat") and conv.get("message_count", 0) == 0:
        new_title = _derive_title(user_content)

    preview = " ".join(assistant_content.split())[:110]
    db["Conversations"].update_one(
        {"_id": conv["_id"]},
        {
            "$set": {
                "title": new_title,
                "topic": topic,
                "tool_id": tool_id,
                "last_message_preview": preview,
                "updated_at": ai_now,
            },
            "$inc": {"message_count": 2},
        },
    )
    record_usage_event(db, uid=uid, topic=topic, tool_id=tool_id, messages_delta=2, conversations_delta=0)
    return user_doc, ai_doc


async def _parse_uploaded_files(files: List[UploadFile]) -> tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    settings = get_settings()
    max_bytes = settings.max_upload_mb * 1024 * 1024
    parsed_for_gemini: List[Dict[str, Any]] = []
    meta_for_db: List[Dict[str, Any]] = []

    for f in files:
        data = await f.read()
        if len(data) > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"File '{f.filename}' exceeds {settings.max_upload_mb} MB limit.",
            )
        mime_type = f.content_type or "application/octet-stream"
        extracted_text, is_image = extract_file_content(f.filename or "attachment", mime_type, data)
        meta_for_db.append(
            {
                "filename": f.filename or "attachment",
                "mime_type": mime_type,
                "size_bytes": len(data),
            }
        )
        if is_image:
            parsed_for_gemini.append(
                {
                    "filename": f.filename or "image",
                    "mime_type": mime_type,
                    "image_bytes": data,
                }
            )
        elif mime_type.startswith("audio/"):
            parsed_for_gemini.append(
                {
                    "filename": f.filename or "voice.webm",
                    "mime_type": mime_type.split(";")[0].strip(),
                    "audio_bytes": data,
                }
            )
        else:
            parsed_for_gemini.append(
                {
                    "filename": f.filename or "attachment",
                    "mime_type": mime_type,
                    "extracted_text": extracted_text,
                }
            )
    return parsed_for_gemini, meta_for_db


@router.post("/{conversation_id}/message")
def send_message(
    conversation_id: str,
    payload: SendMessageRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
    gemini: GeminiService = Depends(get_gemini_service),
):
    """Send a message and receive a full Gemini response persisted to MongoDB."""
    conv = _ensure_conversation(db, conversation_id, current_user.uid)
    tool_id = payload.tool_id or conv.get("tool_id") or "general"
    history = _load_history(db, conversation_id, current_user.uid)

    try:
        reply_text = gemini.generate_reply(history=history, message=payload.content, tool_id=tool_id)
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"Gemini API error: {exc}") from exc

    user_doc, ai_doc = _save_message_pair_updates(
        db=db,
        conv=conv,
        uid=current_user.uid,
        user_content=payload.content,
        assistant_content=reply_text,
        tool_id=tool_id,
        model_name=gemini.model,
        attachments_meta=[],
    )
    return {
        "user_message": MessageResponse(**serialize_doc(user_doc)),
        "assistant_message": MessageResponse(**serialize_doc(ai_doc)),
    }


@router.post("/{conversation_id}/stream")
async def stream_message(
    conversation_id: str,
    content: str = Form(default=""),
    tool_id: Optional[str] = Form(default=None),
    files: List[UploadFile] = File(default=[]),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
    gemini: GeminiService = Depends(get_gemini_service),
):
    """Stream a Gemini AI response over Server-Sent Events (SSE) with optional file attachments."""
    clean_content = (content or "").strip()
    if not clean_content and not files:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Message content or attachment is required.")

    conv = _ensure_conversation(db, conversation_id, current_user.uid)
    active_tool = tool_id or conv.get("tool_id") or "general"
    history = _load_history(db, conversation_id, current_user.uid)
    parsed_attachments, attachments_meta = await _parse_uploaded_files(files)

    effective_prompt = clean_content or "Analyze the attached file(s) and respond helpfully."

    # Save user message immediately
    now = utc_now()
    user_doc = {
        "conversation_id": conversation_id,
        "firebase_uid": current_user.uid,
        "role": "user",
        "content": effective_prompt,
        "attachments": attachments_meta,
        "feedback": None,
        "model": None,
        "created_at": now,
    }
    user_res = db["Messages"].insert_one(user_doc)
    user_doc["_id"] = user_res.inserted_id

    def event_stream():
        yield f"data: {json.dumps({'type': 'user_message', 'message': serialize_doc(user_doc)}, default=str)}\n\n"
        chunks: List[str] = []
        try:
            for delta in gemini.stream_reply(
                history=history,
                message=effective_prompt,
                tool_id=active_tool,
                attachments=parsed_attachments,
            ):
                chunks.append(delta)
                yield f"data: {json.dumps({'type': 'chunk', 'text': delta})}\n\n"
        except Exception as exc:
            err_msg = str(exc)
            yield f"data: {json.dumps({'type': 'error', 'detail': err_msg})}\n\n"
            return

        full_reply = "".join(chunks).strip() or "(No response returned by model.)"
        ai_now = utc_now()
        ai_doc = {
            "conversation_id": conversation_id,
            "firebase_uid": current_user.uid,
            "role": "assistant",
            "content": full_reply,
            "attachments": [],
            "feedback": None,
            "model": gemini.model,
            "created_at": ai_now,
        }
        ai_res = db["Messages"].insert_one(ai_doc)
        ai_doc["_id"] = ai_res.inserted_id

        topic = classify_topic(effective_prompt, tool_id=active_tool)
        new_title = conv.get("title") or "New Conversation"
        if new_title in ("New Conversation", "Untitled Chat") and conv.get("message_count", 0) == 0:
            new_title = _derive_title(effective_prompt)

        db["Conversations"].update_one(
            {"_id": conv["_id"]},
            {
                "$set": {
                    "title": new_title,
                    "topic": topic,
                    "tool_id": active_tool,
                    "last_message_preview": " ".join(full_reply.split())[:110],
                    "updated_at": ai_now,
                },
                "$inc": {"message_count": 2},
            },
        )
        record_usage_event(db, uid=current_user.uid, topic=topic, tool_id=active_tool, messages_delta=2, conversations_delta=0)

        yield f"data: {json.dumps({'type': 'done', 'message': serialize_doc(ai_doc), 'conversation_title': new_title, 'topic': topic}, default=str)}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@router.post("/{conversation_id}/regenerate", response_model=MessageResponse)
def regenerate_last_response(
    conversation_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
    gemini: GeminiService = Depends(get_gemini_service),
):
    """Regenerate the latest assistant message using the preceding conversation history."""
    conv = _ensure_conversation(db, conversation_id, current_user.uid)
    messages = list(
        db["Messages"]
        .find({"conversation_id": conversation_id, "firebase_uid": current_user.uid})
        .sort("created_at", 1)
    )
    if not messages:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No messages to regenerate.")

    last_user_idx = None
    for i in range(len(messages) - 1, -1, -1):
        if messages[i].get("role") == "user":
            last_user_idx = i
            break
    if last_user_idx is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No user prompt found to regenerate.")

    history = messages[:last_user_idx]
    user_prompt = messages[last_user_idx]["content"]
    tool_id = conv.get("tool_id") or "general"

    try:
        new_reply = gemini.generate_reply(history=history, message=user_prompt, tool_id=tool_id)
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"Gemini API error: {exc}") from exc

    now = utc_now()
    if messages[-1].get("role") == "assistant":
        target_id = messages[-1]["_id"]
        db["Messages"].update_one(
            {"_id": target_id},
            {"$set": {"content": new_reply, "model": gemini.model, "feedback": None, "created_at": now}},
        )
        updated = db["Messages"].find_one({"_id": target_id})
    else:
        doc = {
            "conversation_id": conversation_id,
            "firebase_uid": current_user.uid,
            "role": "assistant",
            "content": new_reply,
            "attachments": [],
            "feedback": None,
            "model": gemini.model,
            "created_at": now,
        }
        res = db["Messages"].insert_one(doc)
        doc["_id"] = res.inserted_id
        updated = doc

    db["Conversations"].update_one(
        {"_id": conv["_id"]},
        {"$set": {"last_message_preview": " ".join(new_reply.split())[:110], "updated_at": now}},
    )
    return MessageResponse(**serialize_doc(updated))


@router.patch("/messages/{message_id}/feedback", response_model=MessageResponse)
def update_message_feedback(
    message_id: str,
    payload: MessageFeedbackRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Save like/dislike feedback on a specific assistant message."""
    oid = parse_object_id(message_id)
    if oid is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found.")
    msg = db["Messages"].find_one({"_id": oid, "firebase_uid": current_user.uid})
    if not msg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found.")

    db["Messages"].update_one({"_id": oid}, {"$set": {"feedback": payload.feedback}})
    updated = db["Messages"].find_one({"_id": oid})
    return MessageResponse(**serialize_doc(updated))
