import os
from functools import lru_cache
from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Application settings loaded from backend/.env and environment variables."""

    app_name: str = "Luffy AI API"
    app_version: str = "1.0.0"

    # Google Gemini API
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash"
    gemini_image_model: str = "gemini-3.1-flash-image"

    # MongoDB Atlas (plus optional local MongoDB fallback)
    mongodb_uri: str = ""
    mongodb_fallback_uri: str = ""
    mongodb_db_name: str = "luffy_ai"

    # Firebase Admin SDK
    firebase_service_account_path: str = ""
    firebase_service_account_json: str = ""
    firebase_project_id: str = ""

    # CORS & Upload limits
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,https://luffyai-git-main-siva-d2e5.vercel.app"
    max_upload_mb: int = 10

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origin_list(self) -> List[str]:
        origins = [o.strip() for o in self.cors_origins.split(",") if o.strip()]
        for env_key in ("VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL"):
            host = os.getenv(env_key, "").strip()
            if host:
                url = host if host.startswith("http") else f"https://{host}"
                if url not in origins:
                    origins.append(url)
        return origins


@lru_cache
def get_settings() -> Settings:
    return Settings()
