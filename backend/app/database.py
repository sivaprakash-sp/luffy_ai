import os
from typing import Optional
import certifi
from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.database import Database
from pymongo.errors import PyMongoError
from .config import get_settings

_client: Optional[MongoClient] = None
_db: Optional[Database] = None
_last_db_error: Optional[str] = None
_db_mode: Optional[str] = None


def _connect_uri(uri: str) -> MongoClient:
    is_atlas = uri.startswith("mongodb+srv://") or "tls=true" in uri.lower()
    kwargs = {
        "serverSelectionTimeoutMS": 15000 if is_atlas else 3000,
        "connectTimeoutMS": 10000 if is_atlas else 3000,
    }
    if is_atlas:
        kwargs["tlsCAFile"] = certifi.where()
    client = MongoClient(uri, **kwargs)
    client.admin.command("ping")
    return client


def init_db(client: Optional[MongoClient] = None, db_name: Optional[str] = None) -> Database:
    """Initialize MongoDB (Atlas primary with optional local MongoDB fallback) and ensure indexes."""
    global _client, _db, _last_db_error, _db_mode
    settings = get_settings()

    if client is not None:
        _client = client
        _last_db_error = None
        _db_mode = "custom"
    else:
        if not settings.mongodb_uri and not settings.mongodb_fallback_uri:
            if os.getenv("VERCEL"):
                _last_db_error = (
                    "MONGODB_URI is not configured in Vercel Environment Variables. "
                    "Replace the placeholder with your MongoDB Atlas URI and redeploy."
                )
            else:
                _last_db_error = "MONGODB_URI is not configured in backend/.env."
            raise RuntimeError(_last_db_error)

        atlas_err: Optional[str] = None
        if settings.mongodb_uri:
            try:
                _client = _connect_uri(settings.mongodb_uri)
                _last_db_error = None
                _db_mode = "atlas"
            except PyMongoError as exc:
                _client = None
                msg = str(exc)
                if "TLSV1_ALERT_INTERNAL_ERROR" in msg or "ServerSelectionTimeoutError" in type(exc).__name__:
                    atlas_err = (
                        "MongoDB Atlas rejected the TLS connection. Check MongoDB Atlas -> Security -> Network Access "
                        "and whitelist your current IP address (or 0.0.0.0/0 for development)."
                    )
                else:
                    atlas_err = f"MongoDB Atlas connection failed: {msg}"

        if _client is None and settings.mongodb_fallback_uri:
            try:
                _client = _connect_uri(settings.mongodb_fallback_uri)
                _last_db_error = atlas_err
                _db_mode = "local"
            except PyMongoError as exc:
                _client = None
                _db = None
                _db_mode = None
                _last_db_error = f"{atlas_err or ''} | Fallback MongoDB failed: {exc}".strip(" |")
                raise RuntimeError(_last_db_error) from exc

        if _client is None:
            _db = None
            _db_mode = None
            _last_db_error = atlas_err or "MongoDB connection failed."
            raise RuntimeError(_last_db_error)

    target_db_name = db_name or settings.mongodb_db_name or "luffy_ai"
    _db = _client[target_db_name]
    ensure_indexes(_db)
    return _db


def ensure_indexes(db: Database) -> None:
    """Create indexes for all Luffy AI MongoDB collections (core + Collaborators + Smart Prompt Improver)."""
    db["Users"].create_index([("firebase_uid", ASCENDING)], unique=True)
    db["Users"].create_index([("email", ASCENDING)])
    db["Conversations"].create_index([("firebase_uid", ASCENDING), ("updated_at", DESCENDING)])
    db["Conversations"].create_index([("firebase_uid", ASCENDING), ("is_pinned", DESCENDING)])
    db["Messages"].create_index([("conversation_id", ASCENDING), ("created_at", ASCENDING)])
    db["Messages"].create_index([("firebase_uid", ASCENDING), ("created_at", DESCENDING)])
    db["UserSettings"].create_index([("firebase_uid", ASCENDING)], unique=True)
    db["UsageAnalytics"].create_index([("firebase_uid", ASCENDING), ("date", ASCENDING)], unique=True)
    db["UsageAnalytics"].create_index([("firebase_uid", ASCENDING), ("month", ASCENDING)])
    db["FavouriteTools"].create_index([("firebase_uid", ASCENDING), ("tool_id", ASCENDING)], unique=True)

    # Feature 1: Collaborators System
    db["Workspaces"].create_index([("owner_uid", ASCENDING), ("updated_at", DESCENDING)])
    db["Workspaces"].create_index([("created_at", DESCENDING)])
    db["Invitations"].create_index([("invitee_email", ASCENDING), ("status", ASCENDING)])
    db["Invitations"].create_index([("workspace_id", ASCENDING), ("invitee_email", ASCENDING)])
    db["WorkspaceMembers"].create_index([("workspace_id", ASCENDING), ("user_id", ASCENDING)], unique=True)
    db["WorkspaceMembers"].create_index([("user_id", ASCENDING), ("joined_at", DESCENDING)])
    db["SharedMessages"].create_index([("workspace_id", ASCENDING), ("created_at", ASCENDING)])
    db["ActivityHistory"].create_index([("workspace_id", ASCENDING), ("created_at", DESCENDING)])

    # Feature 2: Smart Prompt Improver
    db["ImprovedPrompts"].create_index([("firebase_uid", ASCENDING), ("updated_at", DESCENDING)])


def get_db() -> Database:
    """FastAPI dependency returning the active MongoDB database instance."""
    global _db
    if _db is None:
        return init_db()
    return _db


def get_db_status() -> tuple[bool, Optional[str], Optional[str]]:
    return (_db is not None), _last_db_error, _db_mode


def close_db() -> None:
    """Close the MongoDB connection cleanly on shutdown."""
    global _client, _db, _db_mode
    if _client is not None:
        _client.close()
    _client = None
    _db = None
    _db_mode = None
