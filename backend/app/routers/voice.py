import re
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pymongo.database import Database
from ..config import get_settings
from ..database import get_db
from ..middleware.auth import get_current_user
from ..models.schemas import AuthenticatedUser, MessageResponse
from ..services.analytics_tracker import parse_object_id, record_usage_event, serialize_doc, utc_now
from ..services.gemini_service import GeminiService, classify_topic, get_gemini_service

router = APIRouter(prefix="/api/voice", tags=["Voice AI Assistant"])


def strip_markdown_for_speech(text: str) -> str:
    """Convert markdown text into clean natural text suitable for Text-to-Speech playback."""
    cleaned = re.sub(r"```[\s\S]*?```", " Code snippet provided on screen. ", text or "")
    cleaned = re.sub(r"`([^`]+)`", r"\1", cleaned)
    cleaned = re.sub(r"^#{1,6}\s+", "", cleaned, flags=re.MULTILINE)
    cleaned = re.sub(r"\*\*([^*]+)\*\*", r"\1", cleaned)
    cleaned = re.sub(r"\*([^*]+)\*", r"\1", cleaned)
    cleaned = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", cleaned)
    cleaned = re.sub(r"^\s*[-*+]\s+", "", cleaned, flags=re.MULTILINE)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


@router.post("/respond")
async def voice_respond(
    transcript: str = Form(default=""),
    conversation_id: Optional[str] = Form(default=None),
    language: str = Form(default="English (US)"),
    response_style: str = Form(default="concise"),
    audio: Optional[UploadFile] = File(default=None),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
    gemini: GeminiService = Depends(get_gemini_service),
):
    """
    Process a Voice AI Assistant turn from either a speech transcript or an uploaded audio clip.
    Persists the conversation and messages in MongoDB and returns text + TTS-friendly speech_text.
    """
    clean_transcript = (transcript or "").strip()
    attachments_for_gemini: List[Dict[str, Any]] = []
    attachments_meta: List[Dict[str, Any]] = []

    if audio is not None:
        settings = get_settings()
        audio_bytes = await audio.read()
        if len(audio_bytes) > settings.max_upload_mb * 1024 * 1024:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"Audio clip exceeds {settings.max_upload_mb} MB limit.",
            )
        if audio_bytes:
            mime = audio.content_type or "audio/webm"
            # Normalize codec parameters like audio/webm;codecs=opus
            base_mime = mime.split(";")[0].strip() or "audio/webm"
            attachments_for_gemini.append(
                {
                    "filename": audio.filename or "voice_input.webm",
                    "mime_type": base_mime,
                    "audio_bytes": audio_bytes,
                }
            )
            attachments_meta.append(
                {
                    "filename": audio.filename or "voice_input.webm",
                    "mime_type": base_mime,
                    "size_bytes": len(audio_bytes),
                }
            )

    if not clean_transcript and not attachments_for_gemini:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide either a voice transcript or an audio recording.",
        )

    # Resolve or create Voice AI conversation
    conv = None
    if conversation_id:
        oid = parse_object_id(conversation_id)
        if oid is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
        conv = db["Conversations"].find_one({"_id": oid, "firebase_uid": current_user.uid})
        if not conv:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")

    now = utc_now()
    is_new_conv = False
    if conv is None:
        is_new_conv = True
        title_seed = clean_transcript or "Voice AI Session"
        title = f"Voice: {title_seed[:48]}" + ("..." if len(title_seed) > 48 else "")
        conv_doc = {
            "firebase_uid": current_user.uid,
            "title": title,
            "tool_id": "voice-assistant",
            "topic": classify_topic(clean_transcript or "voice", tool_id="general"),
            "is_pinned": False,
            "is_favourite": False,
            "last_message_preview": "",
            "message_count": 0,
            "created_at": now,
            "updated_at": now,
        }
        res = db["Conversations"].insert_one(conv_doc)
        conv_doc["_id"] = res.inserted_id
        conv = conv_doc

    conv_id = str(conv["_id"])
    history = list(
        db["Messages"]
        .find({"conversation_id": conv_id, "firebase_uid": current_user.uid})
        .sort("created_at", -1)
        .limit(16)
    )
    history.reverse()

    style_hint = (
        "Keep your answer brief (2-4 spoken sentences) unless detail is needed."
        if response_style == "concise"
        else "Provide a thorough yet natural spoken explanation."
    )
    prompt_to_gemini = (
        f"[Voice Assistant Mode · Language: {language} · {style_hint}]\n"
        + (clean_transcript if clean_transcript else "Listen to the attached voice audio and respond directly to the user's request.")
    )

    try:
        reply_text = gemini.generate_reply(
            history=history,
            message=prompt_to_gemini,
            tool_id="voice-assistant",
            attachments=attachments_for_gemini,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"Gemini Voice API error: {exc}") from exc

    user_display_text = clean_transcript or "🎤 Voice audio message"
    user_doc = {
        "conversation_id": conv_id,
        "firebase_uid": current_user.uid,
        "role": "user",
        "content": user_display_text,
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
        "firebase_uid": current_user.uid,
        "role": "assistant",
        "content": reply_text,
        "attachments": [],
        "feedback": None,
        "model": gemini.model,
        "created_at": ai_now,
    }
    ai_res = db["Messages"].insert_one(ai_doc)
    ai_doc["_id"] = ai_res.inserted_id

    topic = classify_topic(user_display_text, tool_id=conv.get("tool_id"))
    db["Conversations"].update_one(
        {"_id": conv["_id"]},
        {
            "$set": {
                "topic": topic,
                "last_message_preview": " ".join(reply_text.split())[:110],
                "updated_at": ai_now,
            },
            "$inc": {"message_count": 2},
        },
    )
    record_usage_event(
        db,
        uid=current_user.uid,
        topic=topic,
        tool_id="voice-assistant",
        messages_delta=2,
        conversations_delta=1 if is_new_conv else 0,
    )

    return {
        "conversation_id": conv_id,
        "user_message": MessageResponse(**serialize_doc(user_doc)),
        "assistant_message": MessageResponse(**serialize_doc(ai_doc)),
        "speech_text": strip_markdown_for_speech(reply_text),
        "model": gemini.model,
    }
