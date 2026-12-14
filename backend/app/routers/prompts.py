from typing import List
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pymongo import DESCENDING
from pymongo.database import Database
from ..database import get_db
from ..middleware.auth import get_current_user
from ..models.schemas import (
    AuthenticatedUser,
    ImprovedPromptResponse,
    PromptImproveRequest,
    PromptRegenerateRequest,
    PromptUpdateRequest,
)
from ..services.analytics_tracker import parse_object_id, record_usage_event, serialize_doc, utc_now
from ..services.gemini_service import GeminiService, get_gemini_service

router = APIRouter(prefix="/api/prompts", tags=["Smart Prompt Improver"])


def _get_owned_prompt(db: Database, prompt_id: str, uid: str) -> dict:
    oid = parse_object_id(prompt_id)
    if oid is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Prompt record not found.")
    doc = db["ImprovedPrompts"].find_one({"_id": oid, "firebase_uid": uid})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Prompt record not found.")
    return doc


@router.post("/improve", response_model=ImprovedPromptResponse, status_code=status.HTTP_201_CREATED)
def improve_prompt(
    payload: PromptImproveRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
    gemini: GeminiService = Depends(get_gemini_service),
):
    """Enhance a simple user prompt with context and multiple structured suggestions via Gemini."""
    try:
        result = gemini.improve_prompt(
            original_prompt=payload.original_prompt,
            context=payload.context,
            tone=payload.tone,
        )
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"Gemini API error: {exc}") from exc

    now = utc_now()
    doc = {
        "firebase_uid": current_user.uid,
        "original_prompt": payload.original_prompt.strip(),
        "context": payload.context.strip(),
        "tone": payload.tone,
        "context_summary": result["context_summary"],
        "improved_prompt": result["improved_prompt"],
        "suggestions": result["suggestions"],
        "selected_index": 0,
        "model": gemini.model,
        "created_at": now,
        "updated_at": now,
    }
    res = db["ImprovedPrompts"].insert_one(doc)
    doc["_id"] = res.inserted_id

    record_usage_event(
        db,
        uid=current_user.uid,
        topic="Writing & Research",
        tool_id="prompt-improver",
        messages_delta=1,
        conversations_delta=0,
    )
    return ImprovedPromptResponse(**serialize_doc(doc))


@router.post("/regenerate", response_model=ImprovedPromptResponse)
def regenerate_prompt(
    payload: PromptRegenerateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
    gemini: GeminiService = Depends(get_gemini_service),
):
    """Generate fresh improved prompt variations and update history if prompt_id is provided."""
    existing = _get_owned_prompt(db, payload.prompt_id, current_user.uid) if payload.prompt_id else None

    try:
        result = gemini.improve_prompt(
            original_prompt=payload.original_prompt,
            context=payload.context,
            tone=payload.tone,
            variation_hint="Provide fresh, distinct angles and wording different from standard generic rewrites.",
        )
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"Gemini API error: {exc}") from exc

    now = utc_now()
    if existing:
        db["ImprovedPrompts"].update_one(
            {"_id": existing["_id"]},
            {
                "$set": {
                    "original_prompt": payload.original_prompt.strip(),
                    "context": payload.context.strip(),
                    "tone": payload.tone,
                    "context_summary": result["context_summary"],
                    "improved_prompt": result["improved_prompt"],
                    "suggestions": result["suggestions"],
                    "selected_index": 0,
                    "model": gemini.model,
                    "updated_at": now,
                }
            },
        )
        updated = db["ImprovedPrompts"].find_one({"_id": existing["_id"]})
        return ImprovedPromptResponse(**serialize_doc(updated))

    doc = {
        "firebase_uid": current_user.uid,
        "original_prompt": payload.original_prompt.strip(),
        "context": payload.context.strip(),
        "tone": payload.tone,
        "context_summary": result["context_summary"],
        "improved_prompt": result["improved_prompt"],
        "suggestions": result["suggestions"],
        "selected_index": 0,
        "model": gemini.model,
        "created_at": now,
        "updated_at": now,
    }
    res = db["ImprovedPrompts"].insert_one(doc)
    doc["_id"] = res.inserted_id
    return ImprovedPromptResponse(**serialize_doc(doc))


@router.get("/history", response_model=List[ImprovedPromptResponse])
def list_prompt_history(
    limit: int = Query(default=50, ge=1, le=100),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Return the authenticated user's saved Smart Prompt Improver history."""
    cursor = (
        db["ImprovedPrompts"]
        .find({"firebase_uid": current_user.uid})
        .sort("updated_at", DESCENDING)
        .limit(limit)
    )
    return [ImprovedPromptResponse(**serialize_doc(doc)) for doc in cursor]


@router.put("/{prompt_id}", response_model=ImprovedPromptResponse)
def update_saved_prompt(
    prompt_id: str,
    payload: PromptUpdateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Save manual user edits or active suggestion selection to an improved prompt."""
    doc = _get_owned_prompt(db, prompt_id, current_user.uid)
    clean_text = payload.improved_prompt.strip()
    suggestions = list(doc.get("suggestions") or [])
    idx = payload.selected_index if payload.selected_index is not None else doc.get("selected_index", 0)
    if 0 <= idx < len(suggestions):
        suggestions[idx] = clean_text
    elif clean_text not in suggestions:
        suggestions.insert(0, clean_text)
        idx = 0

    db["ImprovedPrompts"].update_one(
        {"_id": doc["_id"]},
        {
            "$set": {
                "improved_prompt": clean_text,
                "suggestions": suggestions,
                "selected_index": idx,
                "updated_at": utc_now(),
            }
        },
    )
    updated = db["ImprovedPrompts"].find_one({"_id": doc["_id"]})
    return ImprovedPromptResponse(**serialize_doc(updated))


@router.delete("/{prompt_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_saved_prompt(
    prompt_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Delete a saved prompt from MongoDB Prompt History."""
    doc = _get_owned_prompt(db, prompt_id, current_user.uid)
    db["ImprovedPrompts"].delete_one({"_id": doc["_id"]})
