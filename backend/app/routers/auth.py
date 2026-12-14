from fastapi import APIRouter, Depends
from pymongo.database import Database
from pymongo.errors import DuplicateKeyError
from ..database import get_db
from ..middleware.auth import get_current_user
from ..models.schemas import AuthenticatedUser, UserProfileResponse
from ..services.analytics_tracker import utc_now

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


@router.post("/sync", response_model=UserProfileResponse)
def sync_authenticated_user(
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Ensure the Firebase user exists in MongoDB Users and UserSettings collections."""
    now = utc_now()
    existing = db["Users"].find_one({"firebase_uid": current_user.uid})
    if existing:
        update_fields = {"last_login_at": now, "updated_at": now}
        if current_user.email and not existing.get("email"):
            update_fields["email"] = current_user.email
        if current_user.picture and not existing.get("photo_url"):
            update_fields["photo_url"] = current_user.picture
        db["Users"].update_one({"firebase_uid": current_user.uid}, {"$set": update_fields})
        user_doc = db["Users"].find_one({"firebase_uid": current_user.uid})
    else:
        user_doc = {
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
            db["Users"].insert_one(user_doc)
        except DuplicateKeyError:
            user_doc = db["Users"].find_one({"firebase_uid": current_user.uid})

    try:
        db["UserSettings"].update_one(
            {"firebase_uid": current_user.uid},
            {
                "$setOnInsert": {
                    "firebase_uid": current_user.uid,
                    "theme": "obsidian-gold",
                    "language": "English (US)",
                    "notifications": {
                        "task_alerts": True,
                        "weekly_digest": True,
                        "new_tools": False,
                    },
                    "privacy": {
                        "exclude_training": True,
                        "encrypted_memory": True,
                        "auto_archive_90d": False,
                    },
                    "updated_at": now,
                }
            },
            upsert=True,
        )
    except DuplicateKeyError:
        pass

    return UserProfileResponse(
        firebase_uid=user_doc["firebase_uid"],
        email=user_doc.get("email", ""),
        display_name=user_doc.get("display_name", "Luffy User"),
        photo_url=user_doc.get("photo_url"),
        plan=user_doc.get("plan", "Pro"),
        bio=user_doc.get("bio", ""),
        created_at=user_doc["created_at"],
        updated_at=user_doc["updated_at"],
    )


@router.get("/me", response_model=UserProfileResponse)
def get_me(
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Return the authenticated user's MongoDB profile."""
    return sync_authenticated_user(current_user=current_user, db=db)
