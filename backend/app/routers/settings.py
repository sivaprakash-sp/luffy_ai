from fastapi import APIRouter, Depends, HTTPException, status
from pymongo.database import Database
from pymongo.errors import DuplicateKeyError
from ..database import get_db
from ..middleware.auth import get_current_user
from ..models.schemas import (
    AuthenticatedUser,
    UpdateProfileRequest,
    UpdateSettingsRequest,
    UserProfileResponse,
    UserSettingsResponse,
)
from ..services.analytics_tracker import utc_now

router = APIRouter(prefix="/api/settings", tags=["Profile & Settings"])


@router.get("/profile", response_model=UserProfileResponse)
def get_profile(
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    doc = db["Users"].find_one({"firebase_uid": current_user.uid})
    if not doc:
        now = utc_now()
        doc = {
            "firebase_uid": current_user.uid,
            "email": current_user.email,
            "display_name": current_user.name or "Luffy User",
            "photo_url": current_user.picture,
            "plan": "Pro",
            "bio": "",
            "created_at": now,
            "updated_at": now,
            "last_login_at": now,
        }
        try:
            db["Users"].insert_one(doc)
        except DuplicateKeyError:
            doc = db["Users"].find_one({"firebase_uid": current_user.uid})
    return UserProfileResponse(**doc)


@router.patch("/profile", response_model=UserProfileResponse)
def update_profile(
    payload: UpdateProfileRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    now = utc_now()
    updates = {"updated_at": now}
    if payload.display_name is not None:
        updates["display_name"] = payload.display_name.strip()
    if payload.photo_url is not None:
        updates["photo_url"] = payload.photo_url.strip() or None
    if payload.bio is not None:
        updates["bio"] = payload.bio.strip()

    res = db["Users"].update_one({"firebase_uid": current_user.uid}, {"$set": updates})
    if res.matched_count == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User profile not found.")
    doc = db["Users"].find_one({"firebase_uid": current_user.uid})
    return UserProfileResponse(**doc)


@router.get("/preferences", response_model=UserSettingsResponse)
def get_preferences(
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    doc = db["UserSettings"].find_one({"firebase_uid": current_user.uid})
    if not doc:
        now = utc_now()
        doc = {
            "firebase_uid": current_user.uid,
            "theme": "obsidian-gold",
            "language": "English (US)",
            "notifications": {"task_alerts": True, "weekly_digest": True, "new_tools": False},
            "privacy": {"exclude_training": True, "encrypted_memory": True, "auto_archive_90d": False},
            "updated_at": now,
        }
        try:
            db["UserSettings"].insert_one(doc)
        except DuplicateKeyError:
            doc = db["UserSettings"].find_one({"firebase_uid": current_user.uid})
    return UserSettingsResponse(**doc)


@router.patch("/preferences", response_model=UserSettingsResponse)
def update_preferences(
    payload: UpdateSettingsRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    now = utc_now()
    updates: dict = {"updated_at": now}
    if payload.theme is not None:
        updates["theme"] = payload.theme
    if payload.language is not None:
        updates["language"] = payload.language
    if payload.notifications is not None:
        updates["notifications"] = payload.notifications.model_dump()
    if payload.privacy is not None:
        updates["privacy"] = payload.privacy.model_dump()

    db["UserSettings"].update_one(
        {"firebase_uid": current_user.uid},
        {"$set": updates, "$setOnInsert": {"firebase_uid": current_user.uid}},
        upsert=True,
    )
    doc = db["UserSettings"].find_one({"firebase_uid": current_user.uid})
    return UserSettingsResponse(**doc)
