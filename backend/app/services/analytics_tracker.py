from datetime import datetime, timezone
from typing import Any, Dict, Optional
from bson import ObjectId
from pymongo.database import Database


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def serialize_doc(doc: Dict[str, Any]) -> Dict[str, Any]:
    """Convert MongoDB document _id into string id field."""
    if not doc:
        return doc
    out = dict(doc)
    if "_id" in out:
        out["id"] = str(out.pop("_id"))
    return out


def parse_object_id(value: str) -> Optional[ObjectId]:
    try:
        return ObjectId(value)
    except Exception:
        return None


def record_usage_event(
    db: Database,
    uid: str,
    topic: str = "General",
    tool_id: str = "general",
    messages_delta: int = 1,
    conversations_delta: int = 0,
) -> None:
    """Persist real-time usage metrics into UsageAnalytics and FavouriteTools."""
    now = utc_now()
    date_str = now.strftime("%Y-%m-%d")
    month_str = now.strftime("%Y-%m")
    hour_str = f"{now.hour:02d}"

    safe_topic = (topic or "General").replace(".", "_")
    safe_tool = (tool_id or "general").replace(".", "_")

    inc_fields: Dict[str, int] = {
        "messages_count": messages_delta,
        "conversations_count": conversations_delta,
        f"topics.{safe_topic}": 1,
        f"hourly_counts.{hour_str}": 1,
    }
    if safe_tool != "general":
        inc_fields[f"tools_used.{safe_tool}"] = 1

    db["UsageAnalytics"].update_one(
        {"firebase_uid": uid, "date": date_str},
        {
            "$inc": inc_fields,
            "$set": {"month": month_str, "updated_at": now},
            "$setOnInsert": {"firebase_uid": uid, "date": date_str},
        },
        upsert=True,
    )

    if safe_tool != "general":
        db["FavouriteTools"].update_one(
            {"firebase_uid": uid, "tool_id": safe_tool},
            {
                "$inc": {"usage_count": 1},
                "$set": {"last_used_at": now},
                "$setOnInsert": {
                    "firebase_uid": uid,
                    "tool_id": safe_tool,
                    "is_favourite": False,
                    "created_at": now,
                },
            },
            upsert=True,
        )
