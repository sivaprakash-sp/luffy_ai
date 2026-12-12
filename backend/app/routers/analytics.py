from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Dict, List
from fastapi import APIRouter, Depends, Query
from pymongo import DESCENDING
from pymongo.database import Database
from ..database import get_db
from ..middleware.auth import get_current_user
from ..models.schemas import AuthenticatedUser
from .tools import AI_TOOLS_CATALOG

router = APIRouter(prefix="/api/analytics", tags=["Topic Analytics & Insights"])

TOOL_NAME_MAP = {t["id"]: t["name"] for t in AI_TOOLS_CATALOG}


@router.get("/overview")
def get_analytics_overview(
    period: str = Query(default="weekly", pattern="^(weekly|monthly)$"),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Database = Depends(get_db),
):
    """Aggregate real MongoDB metrics for Home Dashboard and Topic Analytics & Insights."""
    uid = current_user.uid
    now = datetime.now(timezone.utc)

    total_conversations = db["Conversations"].count_documents({"firebase_uid": uid})
    total_messages = db["Messages"].count_documents({"firebase_uid": uid})

    usage_docs = list(db["UsageAnalytics"].find({"firebase_uid": uid}))
    usage_by_date: Dict[str, dict] = {d["date"]: d for d in usage_docs if "date" in d}

    # Active streak calculation (consecutive days up to today or yesterday)
    active_dates = sorted(
        {d["date"] for d in usage_docs if d.get("messages_count", 0) > 0 or d.get("conversations_count", 0) > 0},
        reverse=True,
    )
    streak = 0
    if active_dates:
        cursor_date = now.date()
        if active_dates[0] == (cursor_date - timedelta(days=1)).strftime("%Y-%m-%d"):
            cursor_date = cursor_date - timedelta(days=1)
        active_set = set(active_dates)
        while cursor_date.strftime("%Y-%m-%d") in active_set:
            streak += 1
            cursor_date -= timedelta(days=1)

    # Daily / Weekly usage (last 7 days)
    daily_usage: List[dict] = []
    for offset in range(6, -1, -1):
        day = now.date() - timedelta(days=offset)
        day_str = day.strftime("%Y-%m-%d")
        rec = usage_by_date.get(day_str, {})
        daily_usage.append(
            {
                "date": day_str,
                "label": day.strftime("%a"),
                "messages": int(rec.get("messages_count", 0)),
                "conversations": int(rec.get("conversations_count", 0)),
            }
        )

    # Monthly activity (last 6 months)
    monthly_totals: Dict[str, int] = defaultdict(int)
    for d in usage_docs:
        m = d.get("month")
        if m:
            monthly_totals[m] += int(d.get("messages_count", 0))

    monthly_activity: List[dict] = []
    year, month = now.year, now.month
    months_seq = []
    for _ in range(6):
        months_seq.append((year, month))
        month -= 1
        if month == 0:
            month = 12
            year -= 1
    months_seq.reverse()
    for y, m in months_seq:
        key = f"{y:04d}-{m:02d}"
        label = datetime(y, m, 1).strftime("%b")
        monthly_activity.append({"month": key, "label": label, "messages": monthly_totals.get(key, 0)})

    # Topic distribution from real Conversations
    topic_counts: Dict[str, int] = defaultdict(int)
    for conv in db["Conversations"].find({"firebase_uid": uid}, {"topic": 1}):
        topic_counts[conv.get("topic") or "General"] += 1

    total_topic_sessions = sum(topic_counts.values())
    topic_distribution = []
    for topic, count in sorted(topic_counts.items(), key=lambda x: x[1], reverse=True):
        pct = round((count / total_topic_sessions) * 100) if total_topic_sessions else 0
        topic_distribution.append({"topic": topic, "count": count, "percentage": pct})

    most_discussed_topic = topic_distribution[0]["topic"] if topic_distribution else "No data yet"
    most_discussed_pct = topic_distribution[0]["percentage"] if topic_distribution else 0

    # Frequently used AI tools from FavouriteTools
    tool_docs = list(db["FavouriteTools"].find({"firebase_uid": uid}))
    tool_usage_total = sum(int(t.get("usage_count", 0)) for t in tool_docs)
    frequently_used_tools = []
    for t in sorted(tool_docs, key=lambda x: x.get("usage_count", 0), reverse=True):
        count = int(t.get("usage_count", 0))
        if count <= 0:
            continue
        pct = round((count / tool_usage_total) * 100) if tool_usage_total else 0
        frequently_used_tools.append(
            {
                "tool_id": t["tool_id"],
                "name": TOOL_NAME_MAP.get(t["tool_id"], t["tool_id"]),
                "count": count,
                "percentage": pct,
            }
        )

    # Recent activity timeline from Conversations
    recent_convs = list(
        db["Conversations"]
        .find({"firebase_uid": uid})
        .sort("updated_at", DESCENDING)
        .limit(5)
    )
    timeline = [
        {
            "id": str(c["_id"]),
            "title": c.get("title", "Untitled"),
            "topic": c.get("topic", "General"),
            "tool_name": TOOL_NAME_MAP.get(c.get("tool_id", "general"), "Main Chat"),
            "message_count": int(c.get("message_count", 0)),
            "updated_at": c.get("updated_at"),
        }
        for c in recent_convs
    ]

    # Peak hour insight from real hourly_counts
    hourly_totals: Dict[int, int] = defaultdict(int)
    for d in usage_docs:
        for h_str, cnt in (d.get("hourly_counts") or {}).items():
            try:
                hourly_totals[int(h_str)] += int(cnt)
            except ValueError:
                pass

    if hourly_totals:
        peak_hour = max(hourly_totals, key=lambda h: hourly_totals[h])
        peak_end = (peak_hour + 2) % 24
        insight = (
            f"Your peak Luffy AI activity window is around {peak_hour:02d}:00–{peak_end:02d}:00 UTC, "
            f"with {total_messages} messages exchanged across {total_conversations} conversations."
        )
    else:
        insight = "Start chatting or running AI tools to unlock personalized time-of-day productivity insights."

    hours_saved = round(total_messages * 0.06, 1)  # ~3.6 min saved per AI-assisted exchange
    avg_per_chat = round(total_messages / total_conversations, 1) if total_conversations else 0.0
    weekly_messages = sum(item["messages"] for item in daily_usage)

    return {
        "period": period,
        "kpis": {
            "total_conversations": total_conversations,
            "total_messages": total_messages,
            "hours_saved": hours_saved,
            "active_streak_days": streak,
            "avg_messages_per_chat": avg_per_chat,
            "most_discussed_topic": most_discussed_topic,
            "most_discussed_pct": most_discussed_pct,
            "weekly_messages": weekly_messages,
        },
        "daily_usage": daily_usage,
        "monthly_activity": monthly_activity,
        "topic_distribution": topic_distribution,
        "frequently_used_tools": frequently_used_tools,
        "timeline": timeline,
        "learning_categories": [item["topic"] for item in topic_distribution[:6]],
        "productivity_insight": insight,
    }
