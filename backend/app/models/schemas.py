from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class AuthenticatedUser(BaseModel):
    uid: str
    email: str = ""
    name: str = ""
    picture: Optional[str] = None
    email_verified: bool = False


class UserProfileResponse(BaseModel):
    firebase_uid: str
    email: str
    display_name: str
    photo_url: Optional[str] = None
    plan: str = "Pro"
    bio: str = ""
    created_at: datetime
    updated_at: datetime


class UpdateProfileRequest(BaseModel):
    display_name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    photo_url: Optional[str] = Field(default=None, max_length=500)
    bio: Optional[str] = Field(default=None, max_length=500)


class NotificationPreferences(BaseModel):
    task_alerts: bool = True
    weekly_digest: bool = True
    new_tools: bool = False


class PrivacyPreferences(BaseModel):
    exclude_training: bool = True
    encrypted_memory: bool = True
    auto_archive_90d: bool = False


class UserSettingsResponse(BaseModel):
    firebase_uid: str
    theme: Literal["obsidian-gold", "midnight-charcoal", "high-contrast"] = "obsidian-gold"
    language: str = "English (US)"
    notifications: NotificationPreferences = Field(default_factory=NotificationPreferences)
    privacy: PrivacyPreferences = Field(default_factory=PrivacyPreferences)
    updated_at: datetime


class UpdateSettingsRequest(BaseModel):
    theme: Optional[Literal["obsidian-gold", "midnight-charcoal", "high-contrast"]] = None
    language: Optional[str] = Field(default=None, max_length=50)
    notifications: Optional[NotificationPreferences] = None
    privacy: Optional[PrivacyPreferences] = None


class ConversationCreateRequest(BaseModel):
    title: Optional[str] = Field(default="New Conversation", max_length=140)
    tool_id: Optional[str] = Field(default="general", max_length=60)
    topic: Optional[str] = Field(default="General", max_length=60)


class ConversationUpdateRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=140)
    is_pinned: Optional[bool] = None
    is_favourite: Optional[bool] = None
    topic: Optional[str] = Field(default=None, max_length=60)


class ConversationResponse(BaseModel):
    id: str
    firebase_uid: str
    title: str
    tool_id: str = "general"
    topic: str = "General"
    is_pinned: bool = False
    is_favourite: bool = False
    last_message_preview: str = ""
    message_count: int = 0
    created_at: datetime
    updated_at: datetime


class AttachmentMeta(BaseModel):
    filename: str
    mime_type: str = "text/plain"
    size_bytes: int = 0
    extracted_text: Optional[str] = None


class MessageResponse(BaseModel):
    id: str
    conversation_id: str
    firebase_uid: str
    role: Literal["user", "assistant"]
    content: str
    attachments: List[Dict[str, Any]] = Field(default_factory=list)
    feedback: Optional[Literal["like", "dislike"]] = None
    model: Optional[str] = None
    created_at: datetime


class SendMessageRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=32000)
    tool_id: Optional[str] = Field(default=None, max_length=60)


class MessageFeedbackRequest(BaseModel):
    feedback: Optional[Literal["like", "dislike"]] = None


class ToolRunRequest(BaseModel):
    tool_id: str = Field(..., min_length=1, max_length=60)
    prompt: str = Field(..., min_length=1, max_length=32000)
    options: Dict[str, Any] = Field(default_factory=dict)
    save_to_history: bool = True


class FavouriteToolToggleRequest(BaseModel):
    is_favourite: bool
