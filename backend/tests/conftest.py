import sys
from pathlib import Path
from typing import Dict, Generator, List
import mongomock
import pytest
from fastapi.testclient import TestClient

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.database import ensure_indexes, get_db
from app.main import create_app
from app.middleware.auth import get_current_user
from app.models.schemas import AuthenticatedUser
from app.services.gemini_service import get_gemini_service


class MockGeminiService:
    def __init__(self):
        self.model = "gemini-3.5-flash"
        self.image_model = "gemini-3.1-flash-image"
        self.is_configured = True
        self.calls: List[dict] = []

    def generate_reply(self, history, message, tool_id="general", attachments=None):
        self.calls.append({"history": history, "message": message, "tool_id": tool_id, "attachments": attachments or []})
        history_ctx = f"(context={len(history)} msgs)"
        return f"Luffy AI [{tool_id}] response {history_ctx}: {message[:80]}"

    def stream_reply(self, history, message, tool_id="general", attachments=None) -> Generator[str, None, None]:
        self.calls.append({"history": history, "message": message, "tool_id": tool_id, "attachments": attachments or []})
        yield "Hello "
        yield "from Luffy AI "
        yield f"({tool_id})"

    def generate_image(self, prompt: str, aspect_ratio: str = "1:1"):
        return {
            "generated": False,
            "reason": "Imagen API requires billing-enabled Google Cloud project in test environment.",
        }

    def improve_prompt(self, original_prompt: str, context: str = "", tone: str = "detailed", variation_hint: str = ""):
        self.calls.append({"action": "improve_prompt", "original_prompt": original_prompt, "context": context, "tone": tone, "variation_hint": variation_hint})
        prefix = "Fresh variation: " if variation_hint else ""
        base = (
            f"{prefix}Explain {original_prompt} clearly in {tone} style. "
            "Include definition, workflow, advantages, limitations, and 3 practical examples."
        )
        return {
            "improved_prompt": base,
            "suggestions": [
                base,
                f"{prefix}Step-by-step beginner guide to {original_prompt} with analogies.",
                f"{prefix}Concise technical overview of {original_prompt} with key tradeoffs.",
            ],
            "context_summary": f"Added structured scope and {tone} framing for: {original_prompt[:50]}",
        }


@pytest.fixture
def mock_db():
    client = mongomock.MongoClient()
    db = client["luffy_ai_test"]
    ensure_indexes(db)
    yield db
    client.close()


@pytest.fixture
def mock_gemini():
    return MockGeminiService()


@pytest.fixture
def client_factory(mock_db, mock_gemini):
    def _make_client(uid: str = "firebase-uid-alice", email: str = "alice@luffy.ai", name: str = "Alice"):
        app = create_app()
        user = AuthenticatedUser(uid=uid, email=email, name=name, email_verified=True)
        app.dependency_overrides[get_db] = lambda: mock_db
        app.dependency_overrides[get_current_user] = lambda: user
        app.dependency_overrides[get_gemini_service] = lambda: mock_gemini
        return TestClient(app)

    return _make_client


@pytest.fixture
def unauth_client(mock_db, mock_gemini):
    app = create_app()
    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_gemini_service] = lambda: mock_gemini
    return TestClient(app)
