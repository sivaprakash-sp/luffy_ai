import json
import os
from pathlib import Path
from typing import Optional
import firebase_admin
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials
from fastapi import Depends, HTTPException, status
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from ..config import BACKEND_DIR, get_settings
from ..models.schemas import AuthenticatedUser

_bearer_scheme = HTTPBearer(auto_error=False)
_firebase_initialized = False
_has_service_account = False


def init_firebase_admin() -> bool:
    """Initialize Firebase Admin SDK once from service account path, JSON string, or project ID."""
    global _firebase_initialized, _has_service_account
    if _firebase_initialized or firebase_admin._apps:
        _firebase_initialized = True
        return True

    settings = get_settings()
    try:
        if settings.firebase_service_account_json:
            service_account_info = json.loads(settings.firebase_service_account_json)
            cred = credentials.Certificate(service_account_info)
            firebase_admin.initialize_app(cred)
            _firebase_initialized = True
            _has_service_account = True
            return True

        if settings.firebase_service_account_path:
            raw_path = Path(settings.firebase_service_account_path)
            candidates = [raw_path] if raw_path.is_absolute() else [raw_path, BACKEND_DIR / raw_path, BACKEND_DIR.parent / raw_path]
            resolved = next((p for p in candidates if p.exists()), None)
            if resolved is not None:
                cred = credentials.Certificate(str(resolved))
                firebase_admin.initialize_app(cred)
                _firebase_initialized = True
                _has_service_account = True
                return True

        if settings.firebase_project_id:
            firebase_admin.initialize_app(options={"projectId": settings.firebase_project_id})
            _firebase_initialized = True
            _has_service_account = False
            return True
    except Exception as exc:
        raise RuntimeError(f"Failed to initialize Firebase Admin SDK: {exc}") from exc

    return False


def verify_firebase_token(id_token: str) -> AuthenticatedUser:
    """Verify a Firebase ID token using Admin SDK or Google public Firebase certificates."""
    if not init_firebase_admin():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Firebase Authentication is not configured on the backend. "
                "Set FIREBASE_SERVICE_ACCOUNT_PATH, FIREBASE_SERVICE_ACCOUNT_JSON, or FIREBASE_PROJECT_ID in backend/.env."
            ),
        )

    settings = get_settings()
    try:
        if _has_service_account:
            decoded = firebase_auth.verify_id_token(id_token)
        else:
            decoded = google_id_token.verify_firebase_token(
                id_token,
                google_requests.Request(),
                audience=settings.firebase_project_id,
            )
    except firebase_auth.ExpiredIdTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token has expired. Please sign in again.",
        ) from exc
    except firebase_auth.RevokedIdTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token has been revoked.",
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid or expired Firebase authentication token: {exc}",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or malformed Firebase authentication token.",
        ) from exc

    uid = decoded.get("uid") or decoded.get("user_id") or decoded.get("sub")
    if not uid:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token does not contain a valid user identifier.",
        )

    return AuthenticatedUser(
        uid=uid,
        email=decoded.get("email", ""),
        name=decoded.get("name") or decoded.get("email", "").split("@")[0] or "Luffy User",
        picture=decoded.get("picture"),
        email_verified=bool(decoded.get("email_verified", False)),
    )


async def get_current_user(
    creds: Optional[HTTPAuthorizationCredentials] = Depends(_bearer_scheme),
) -> AuthenticatedUser:
    """FastAPI dependency enforcing Firebase ID token authentication."""
    if creds is None or not creds.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Authorization Bearer token.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return verify_firebase_token(creds.credentials)


def lookup_firebase_user_by_email(email: str) -> Optional[AuthenticatedUser]:
    """Look up a registered user in Firebase Authentication by email when service account is active."""
    clean_email = (email or "").strip().lower()
    if not clean_email:
        return None
    try:
        if not init_firebase_admin() or not _has_service_account:
            return None
        record = firebase_auth.get_user_by_email(clean_email)
        return AuthenticatedUser(
            uid=record.uid,
            email=(record.email or clean_email).lower(),
            name=record.display_name or clean_email.split("@")[0] or "Luffy User",
            picture=record.photo_url,
            email_verified=bool(record.email_verified),
        )
    except Exception:
        return None
