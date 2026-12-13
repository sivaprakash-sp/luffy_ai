from typing import Optional
import certifi
from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.database import Database
from pymongo.errors import PyMongoError
from .config import get_settings

_client: Optional[MongoClient] = None
_db: Optional[Database] = None
_last_db_error: Optional[str] = None


def init_db(client: Optional[MongoClient] = None, db_name: Optional[str] = None) -> Database:
    """Initialize the MongoDB client, select the database, and ensure indexes."""
    global _client, _db, _last_db_error
    settings = get_settings()

    if client is not None:
        _client = client
    else:
        if not settings.mongodb_uri:
            _last_db_error = "MONGODB_URI is not configured in backend/.env."
            raise RuntimeError(_last_db_error)
        kwargs = {"serverSelectionTimeoutMS": 5000}
        if settings.mongodb_uri.startswith("mongodb+srv://") or "tls=true" in settings.mongodb_uri.lower():
            kwargs["tlsCAFile"] = certifi.where()
        try:
            _client = MongoClient(settings.mongodb_uri, **kwargs)
            _client.admin.command("ping")
            _last_db_error = None
        except PyMongoError as exc:
            _client = None
            _db = None
            msg = str(exc)
            if "TLSV1_ALERT_INTERNAL_ERROR" in msg or "ServerSelectionTimeoutError" in type(exc).__name__:
                _last_db_error = (
                    "MongoDB Atlas rejected the TLS connection. Check MongoDB Atlas -> Security -> Network Access "
                    "and whitelist your current IP address (or 0.0.0.0/0 for development)."
                )
            else:
                _last_db_error = f"MongoDB connection failed: {msg}"
            raise RuntimeError(_last_db_error) from exc

    target_db_name = db_name or settings.mongodb_db_name or "luffy_ai"
    _db = _client[target_db_name]
    ensure_indexes(_db)
    return _db


def ensure_indexes(db: Database) -> None:
    """Create indexes for all 6 Luffy AI MongoDB collections."""
    db["Users"].create_index([("firebase_uid", ASCENDING)], unique=True)
    db["Conversations"].create_index([("firebase_uid", ASCENDING), ("updated_at", DESCENDING)])
    db["Conversations"].create_index([("firebase_uid", ASCENDING), ("is_pinned", DESCENDING)])
    db["Messages"].create_index([("conversation_id", ASCENDING), ("created_at", ASCENDING)])
    db["Messages"].create_index([("firebase_uid", ASCENDING), ("created_at", DESCENDING)])
    db["UserSettings"].create_index([("firebase_uid", ASCENDING)], unique=True)
    db["UsageAnalytics"].create_index([("firebase_uid", ASCENDING), ("date", ASCENDING)], unique=True)
    db["UsageAnalytics"].create_index([("firebase_uid", ASCENDING), ("month", ASCENDING)])
    db["FavouriteTools"].create_index([("firebase_uid", ASCENDING), ("tool_id", ASCENDING)], unique=True)


def get_db() -> Database:
    """FastAPI dependency returning the active MongoDB database instance."""
    global _db
    if _db is None:
        return init_db()
    return _db


def get_db_status() -> tuple[bool, Optional[str]]:
    return (_db is not None and _last_db_error is None), _last_db_error


def close_db() -> None:
    """Close the MongoDB connection cleanly on shutdown."""
    global _client, _db
    if _client is not None:
        _client.close()
    _client = None
    _db = None
