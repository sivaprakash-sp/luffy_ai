from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pymongo.database import Database
from ..config import get_settings
from ..database import get_db
from ..middleware.auth import get_current_user
from ..models.schemas import AuthenticatedUser, FavouriteToolToggleRequest
from ..services.analytics_tracker import record_usage_event, serialize_doc, utc_now
from ..services.file_parser import extract_file_content
from ..services.gemini_service import GeminiService, classify_topic, get_gemini_service

router = APIRouter(prefix="/api/tools", tags=["AI Tools"])

AI_TOOLS_CATALOG: List[Dict[str, Any]] = [
    {
        "id": "writing-assistant",
        "name": "AI Writing Assistant",
        "category": "Writing",
        "description": "Draft essays, product briefs, and polished emails with tone control.",
    },
    {
        "id": "code-generator",
        "name": "AI Code Generator",
        "category": "Development",
        "description": "Generate, refactor, and debug TypeScript, Python, and SQL.",
    },
    {
        "id": "image-generator",
        "name": "AI Image Generator",
        "category": "Creative",
        "description": "Create studio-grade illustrations, mockups, and brand concepts.",
    },
    {
        "id": "study-assistant",
        "name": "AI Study Assistant",
        "category": "Learning",
        "description": "Build flashcards, active-recall quizzes, and structured study guides.",
    },
    {
        "id": "summarizer",
        "name": "AI Summarizer",
        "category": "Writing",
        "description": "Distill long articles, transcripts, and reports into crisp takeaways.",
    },
    {
        "id": "translator",
        "name": "AI Translator",
        "category": "Writing",
        "description": "Context-aware translation across 60+ languages with nuance preservation.",
    },
    {
        "id": "data-analyst",
        "name": "AI Data Analyst",
        "category": "Data",
        "description": "Upload CSVs, spot anomalies, and generate clean SQL & chart insights.",
    },
    {
        "id": "pdf-assistant",
        "name": "AI PDF Assistant",
        "category": "Data",
        "description": "Chat with contracts, whitepapers, and manuals with page-level citations.",
    },
    {
        "id": "research-assistant",
        "name": "AI Research Assistant",
        "category": "Data",
        "description": "Synthesize literature, compare sources, and structure citations rapidly.",
    },
    {
        "id": "math-assistant",
        "name": "AI Mathematics Assistant",
        "category": "Learning",
        "description": "Solve calculus, linear algebra, and probability proofs step by step.",
    },
]

TOOL_IDS = {t["id"] for t in AI_TOOLS_CATALOG}


@router.get("")
def list_tools(
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Return all 10 AI tools merged with the current user's MongoDB usage counts and favourites."""
    user_tools = {
        doc["tool_id"]: doc
        for doc in db["FavouriteTools"].find({"firebase_uid": current_user.uid})
    }
    items = []
    for tool in AI_TOOLS_CATALOG:
        stat = user_tools.get(tool["id"], {})
        items.append(
            {
                **tool,
                "is_favourite": bool(stat.get("is_favourite", False)),
                "usage_count": int(stat.get("usage_count", 0)),
                "last_used_at": stat.get("last_used_at"),
            }
        )
    return {"tools": items}


@router.put("/{tool_id}/favourite")
def toggle_favourite_tool(
    tool_id: str,
    payload: FavouriteToolToggleRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    if tool_id not in TOOL_IDS:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown AI tool.")
    now = utc_now()
    db["FavouriteTools"].update_one(
        {"firebase_uid": current_user.uid, "tool_id": tool_id},
        {
            "$set": {"is_favourite": payload.is_favourite},
            "$setOnInsert": {
                "firebase_uid": current_user.uid,
                "tool_id": tool_id,
                "usage_count": 0,
                "last_used_at": None,
                "created_at": now,
            },
        },
        upsert=True,
    )
    doc = db["FavouriteTools"].find_one({"firebase_uid": current_user.uid, "tool_id": tool_id})
    return serialize_doc(doc)


@router.post("/{tool_id}/run")
async def run_ai_tool(
    tool_id: str,
    prompt: str = Form(...),
    options_json: str = Form(default="{}"),
    save_to_history: bool = Form(default=True),
    file: Optional[UploadFile] = File(default=None),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
    gemini: GeminiService = Depends(get_gemini_service),
):
    """Execute any of the 10 AI tools using Gemini (plus optional PDF/CSV/code upload)."""
    if tool_id not in TOOL_IDS:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown AI tool.")

    import json

    try:
        options = json.loads(options_json) if options_json else {}
    except Exception:
        options = {}

    attachments_for_gemini: List[Dict[str, Any]] = []
    attachments_meta: List[Dict[str, Any]] = []
    if file is not None:
        settings = get_settings()
        data = await file.read()
        if len(data) > settings.max_upload_mb * 1024 * 1024:
            raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="File too large.")
        mime_type = file.content_type or "application/octet-stream"
        extracted_text, is_image = extract_file_content(file.filename or "upload", mime_type, data)
        attachments_meta.append({"filename": file.filename, "mime_type": mime_type, "size_bytes": len(data)})
        if is_image:
            attachments_for_gemini.append({"filename": file.filename, "mime_type": mime_type, "image_bytes": data})
        else:
            attachments_for_gemini.append({"filename": file.filename, "mime_type": mime_type, "extracted_text": extracted_text})

    # Image generator special handling: real Imagen call or honest configuration notice
    if tool_id == "image-generator":
        aspect = str(options.get("aspect_ratio", "1:1"))
        try:
            img_result = gemini.generate_image(prompt=prompt.strip(), aspect_ratio=aspect)
        except RuntimeError as exc:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc

        if img_result.get("generated"):
            output_text = f"Generated image for prompt: **{prompt.strip()}** (Model: `{img_result['model']}`)"
        else:
            # Provide an honest architectural prompt-refinement fallback + exact integration status
            refined = gemini.generate_reply(
                history=[],
                message=(
                    f"The image generation model ({gemini.image_model}) could not generate an image right now "
                    f"(reason: {img_result.get('reason')}). Provide a concise, production-ready prompt enhancement "
                    f"for the user's request so they can use it once Imagen access is enabled:\n\n{prompt.strip()}"
                ),
                tool_id="image-generator",
            )
            output_text = (
                f"> **Image Generation Model Notice:** `{gemini.image_model}` did not return an image "
                f"({img_result.get('reason', 'not configured for this API key')}).\n\n"
                f"**Enhanced Studio Prompt:**\n\n{refined}"
            )

        topic = "Creative"
        conversation_id = None
        if save_to_history:
            conversation_id = _save_tool_session(db, current_user.uid, tool_id, prompt, output_text, topic, gemini.model, attachments_meta)
        else:
            record_usage_event(db, uid=current_user.uid, topic=topic, tool_id=tool_id, messages_delta=2, conversations_delta=0)

        return {
            "tool_id": tool_id,
            "output": output_text,
            "image_data_url": img_result.get("image_data_url"),
            "image_generated": bool(img_result.get("generated")),
            "image_error": None if img_result.get("generated") else img_result.get("reason"),
            "conversation_id": conversation_id,
            "model": img_result.get("model") if img_result.get("generated") else gemini.model,
        }

    # Construct rich tool-aware instruction prompt from options
    option_lines = [f"- {k.replace('_', ' ').title()}: {v}" for k, v in options.items() if v]
    formatted_prompt = prompt.strip()
    if option_lines:
        formatted_prompt = "Tool Parameters:\n" + "\n".join(option_lines) + "\n\nRequest:\n" + formatted_prompt

    try:
        output_text = gemini.generate_reply(
            history=[],
            message=formatted_prompt,
            tool_id=tool_id,
            attachments=attachments_for_gemini,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"Gemini API error: {exc}") from exc

    topic = classify_topic(prompt, tool_id=tool_id)
    conversation_id = None
    if save_to_history:
        conversation_id = _save_tool_session(db, current_user.uid, tool_id, prompt, output_text, topic, gemini.model, attachments_meta)
    else:
        record_usage_event(db, uid=current_user.uid, topic=topic, tool_id=tool_id, messages_delta=2, conversations_delta=0)

    return {
        "tool_id": tool_id,
        "output": output_text,
        "conversation_id": conversation_id,
        "model": gemini.model,
    }


def _save_tool_session(
    db: Database,
    uid: str,
    tool_id: str,
    prompt: str,
    output_text: str,
    topic: str,
    model_name: str,
    attachments_meta: List[Dict[str, Any]],
) -> str:
    now = utc_now()
    tool_name = next((t["name"] for t in AI_TOOLS_CATALOG if t["id"] == tool_id), tool_id)
    clean_prompt = " ".join(prompt.strip().split())
    title = f"{tool_name}: {clean_prompt[:40]}" + ("..." if len(clean_prompt) > 40 else "")

    conv_doc = {
        "firebase_uid": uid,
        "title": title,
        "tool_id": tool_id,
        "topic": topic,
        "is_pinned": False,
        "is_favourite": False,
        "last_message_preview": " ".join(output_text.split())[:110],
        "message_count": 2,
        "created_at": now,
        "updated_at": now,
    }
    conv_res = db["Conversations"].insert_one(conv_doc)
    conv_id = str(conv_res.inserted_id)

    db["Messages"].insert_many(
        [
            {
                "conversation_id": conv_id,
                "firebase_uid": uid,
                "role": "user",
                "content": prompt.strip(),
                "attachments": attachments_meta,
                "feedback": None,
                "model": None,
                "created_at": now,
            },
            {
                "conversation_id": conv_id,
                "firebase_uid": uid,
                "role": "assistant",
                "content": output_text,
                "attachments": [],
                "feedback": None,
                "model": model_name,
                "created_at": now,
            },
        ]
    )
    record_usage_event(db, uid=uid, topic=topic, tool_id=tool_id, messages_delta=2, conversations_delta=1)
    return conv_id
