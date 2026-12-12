from typing import Optional
import certifi
from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.database import Database
from .config import get_settings

_client: Optional[MongoClient] = None
_db: Optional[Database] = None


def init_db(client: Optional[MongoClient] = None, db_name: Optional[str] = None) -> Database:
    """Initialize the MongoDB client, select the database, and ensure indexes."""
    global _client, _db
    settings = get_settings()

    if client is not None:
        _client = client
    else:
        if not settings.mongodb_uri:
            raise RuntimeError(
                "MONGODB_URI is not configured. Set MONGODB_URI in backend/.env to connect to MongoDB Atlas."
            )
        kwargs = {"serverSelectionTimeoutMS": 8000}
        if settings.mongodb_uri.startswith("mongodb+srv://") or "tls=true" in settings.mongodb_uri.lower():
            kwargs["tlsCAFile"] = certifi.where()
        _client = MongoClient(settings.mongodb_uri, **kwargs)
        _client.admin.command("ping")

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


def close_db() -> None:
    """Close the MongoDB connection cleanly on shutdown."""
    global _client, _db
    if _client is not None:
        _client.close()
    _client = None
    _db = None
