import base64
import json
import logging
import re
from typing import Any, Dict, Generator, List, Optional
from google import genai
from google.genai import types
from ..config import get_settings

logger = logging.getLogger(__name__)

LUFFY_SYSTEM_INSTRUCTION = """You are Luffy AI, an intelligent, friendly, knowledgeable AI assistant.

Help users with learning, programming, creativity, problem-solving, research, and general questions.

Give clear and accurate answers.
Explain complex concepts simply.
Maintain relevant conversation context.
Be honest when information is unavailable."""

TOOL_SYSTEM_PROMPTS: Dict[str, str] = {
    "general": LUFFY_SYSTEM_INSTRUCTION,
    "writing-assistant": (
        f"{LUFFY_SYSTEM_INSTRUCTION}\n\n"
        "You are currently operating as the Luffy AI Writing Assistant. "
        "Focus on clear structure, persuasive tone, grammar precision, and audience fit."
    ),
    "code-generator": (
        f"{LUFFY_SYSTEM_INSTRUCTION}\n\n"
        "You are currently operating as the Luffy AI Code Assistant. "
        "Provide clean, modular, production-grade code with brief explanations, edge cases, and language-tagged fenced code blocks."
    ),
    "study-assistant": (
        f"{LUFFY_SYSTEM_INSTRUCTION}\n\n"
        "You are currently operating as the Luffy AI Study Assistant. "
        "Break topics into intuitive mental models, active-recall questions, flashcards, and concise study guides."
    ),
    "summarizer": (
        f"{LUFFY_SYSTEM_INSTRUCTION}\n\n"
        "You are currently operating as the Luffy AI Summarizer. "
        "Distill content into an executive summary, key bullet points, and actionable takeaways without losing nuance."
    ),
    "translator": (
        f"{LUFFY_SYSTEM_INSTRUCTION}\n\n"
        "You are currently operating as the Luffy AI Translator. "
        "Translate accurately while preserving idioms, register, and cultural nuance."
    ),
    "research-assistant": (
        f"{LUFFY_SYSTEM_INSTRUCTION}\n\n"
        "You are currently operating as the Luffy AI Research Assistant. "
        "Synthesize perspectives rigorously, surface assumptions, structure findings, and be explicit about any gaps or uncertainty."
    ),
    "data-analyst": (
        f"{LUFFY_SYSTEM_INSTRUCTION}\n\n"
        "You are currently operating as the Luffy AI Data Analyst. "
        "Analyze datasets, CSV previews, metrics, anomalies, and generate clean SQL queries and analytical insights."
    ),
    "math-assistant": (
        f"{LUFFY_SYSTEM_INSTRUCTION}\n\n"
        "You are currently operating as the Luffy AI Mathematics Assistant. "
        "Show clear step-by-step derivations, verify edge cases, and present final answers cleanly."
    ),
    "image-generator": (
        f"{LUFFY_SYSTEM_INSTRUCTION}\n\n"
        "You are currently operating as the Luffy AI Image Studio Assistant. "
        "Help craft rich visual prompts or generate images when the image model is enabled."
    ),
    "pdf-assistant": (
        f"{LUFFY_SYSTEM_INSTRUCTION}\n\n"
        "You are currently operating as the Luffy AI PDF Assistant. "
        "Answer questions grounded strictly in the provided PDF text, citing page markers like [Page N] whenever present."
    ),
    "voice-assistant": (
        f"{LUFFY_SYSTEM_INSTRUCTION}\n\n"
        "You are currently operating as the Luffy Voice AI Assistant. "
        "Respond naturally, warmly, and concisely in a conversational spoken style suitable for text-to-speech playback. "
        "Avoid heavy markdown tables or long lists unless explicitly requested."
    ),
    "grammar-practice": (
        f"{LUFFY_SYSTEM_INSTRUCTION}\n\n"
        "You are facilitating a Shared Grammar Practice room for multiple collaborators. "
        "When members submit sentences, questions, or exercises: "
        "1) Provide the corrected, natural version first. "
        "2) Clearly explain the grammar rule(s) in simple steps so the whole group learns together. "
        "3) Offer 2 natural alternative phrasings and a quick collaborative follow-up practice tip."
    ),
}

TOPIC_KEYWORDS: Dict[str, List[str]] = {
    "System Design": ["architecture", "webhook", "microservice", "kubernetes", "docker", "scalability", "cache", "redis", "queue", "api", "distributed", "billing"],
    "Code & Debug": ["code", "python", "javascript", "typescript", "react", "fastapi", "bug", "error", "function", "refactor", "algorithm", "html", "css"],
    "Data & SQL": ["sql", "csv", "data", "analytics", "cohort", "query", "mongodb", "postgres", "chart", "dataset", "pandas"],
    "Study & Math": ["math", "calculus", "algebra", "eigenvalue", "probability", "integral", "derivative", "study", "flashcard", "quiz", "theorem", "proof"],
    "Writing & Research": ["write", "essay", "email", "summarize", "summary", "translate", "translation", "research", "paper", "report", "blog", "draft"],
    "Creative": ["image", "design", "logo", "story", "creative", "render", "visual", "cinematic"],
}


def classify_topic(text: str, tool_id: Optional[str] = None) -> str:
    """Classify a conversation into a meaningful analytics topic category."""
    if tool_id == "code-generator":
        return "Code & Debug"
    if tool_id == "data-analyst":
        return "Data & SQL"
    if tool_id in ("math-assistant", "study-assistant"):
        return "Study & Math"
    if tool_id in ("writing-assistant", "summarizer", "translator", "research-assistant", "pdf-assistant"):
        return "Writing & Research"
    if tool_id == "image-generator":
        return "Creative"

    lower = (text or "").lower()
    best_topic = "General"
    best_hits = 0
    for topic, keywords in TOPIC_KEYWORDS.items():
        hits = sum(1 for kw in keywords if kw in lower)
        if hits > best_hits:
            best_hits = hits
            best_topic = topic
    return best_topic


class GeminiService:
    """Reusable Google Gemini API service powered by the official google-genai SDK."""

    def __init__(self, api_key: Optional[str] = None, model: Optional[str] = None):
        settings = get_settings()
        self.api_key = api_key if api_key is not None else settings.gemini_api_key
        self.model = model or settings.gemini_model or "gemini-3.5-flash"
        self.image_model = settings.gemini_image_model or "gemini-3.1-flash-image"
        self._client: Optional[genai.Client] = None

    @property
    def is_configured(self) -> bool:
        return bool(self.api_key and not self.api_key.startswith("your_"))

    def _get_client(self) -> genai.Client:
        if not self.is_configured:
            raise RuntimeError(
                "GEMINI_API_KEY is not configured. Add a valid GEMINI_API_KEY in backend/.env."
            )
        if self._client is None:
            self._client = genai.Client(api_key=self.api_key)
        return self._client

    def _build_contents(
        self,
        history: List[Dict[str, Any]],
        new_message: str,
        attachments: Optional[List[Dict[str, Any]]] = None,
    ) -> List[types.Content]:
        contents: List[types.Content] = []
        for msg in history:
            role = "user" if msg.get("role") == "user" else "model"
            text = msg.get("content", "")
            if text:
                contents.append(types.Content(role=role, parts=[types.Part.from_text(text=text)]))

        parts: List[types.Part] = []
        prompt_text = new_message
        if attachments:
            extra_blocks = []
            for att in attachments:
                if att.get("extracted_text"):
                    extra_blocks.append(
                        f"\n\n--- Attached File: {att.get('filename', 'file')} ---\n{att['extracted_text']}\n--- End File ---"
                    )
                elif att.get("image_bytes") and att.get("mime_type"):
                    parts.append(
                        types.Part.from_bytes(
                            data=att["image_bytes"],
                            mime_type=att["mime_type"],
                        )
                    )
                elif att.get("audio_bytes") and att.get("mime_type"):
                    parts.append(
                        types.Part.from_bytes(
                            data=att["audio_bytes"],
                            mime_type=att["mime_type"],
                        )
                    )
            if extra_blocks:
                prompt_text = f"{new_message}{''.join(extra_blocks)}"

        parts.insert(0, types.Part.from_text(text=prompt_text))
        contents.append(types.Content(role="user", parts=parts))
        return contents

    def _fallback_models(self) -> List[str]:
        candidates = [self.model, "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]
        seen = []
        for m in candidates:
            if m and m not in seen:
                seen.append(m)
        return seen

    def generate_reply(
        self,
        history: List[Dict[str, Any]],
        message: str,
        tool_id: str = "general",
        attachments: Optional[List[Dict[str, Any]]] = None,
    ) -> str:
        """Generate a complete non-streaming Gemini reply with conversation context and 503 fallback."""
        client = self._get_client()
        system_instruction = TOOL_SYSTEM_PROMPTS.get(tool_id or "general", LUFFY_SYSTEM_INSTRUCTION)
        contents = self._build_contents(history, message, attachments)
        last_exc: Optional[Exception] = None
        for model_name in self._fallback_models():
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=contents,
                    config=types.GenerateContentConfig(
                        system_instruction=system_instruction,
                        temperature=0.7,
                    ),
                )
                return (response.text or "").strip()
            except Exception as exc:
                last_exc = exc
                err_str = str(exc)
                if "503" in err_str or "UNAVAILABLE" in err_str or "429" in err_str:
                    logger.warning("Model %s temporarily unavailable (%s), trying fallback...", model_name, err_str[:120])
                    continue
                raise
        raise last_exc or RuntimeError("All Gemini models failed.")

    def stream_reply(
        self,
        history: List[Dict[str, Any]],
        message: str,
        tool_id: str = "general",
        attachments: Optional[List[Dict[str, Any]]] = None,
    ) -> Generator[str, None, None]:
        """Yield incremental text chunks from Gemini streaming API with 503 fallback."""
        client = self._get_client()
        system_instruction = TOOL_SYSTEM_PROMPTS.get(tool_id or "general", LUFFY_SYSTEM_INSTRUCTION)
        contents = self._build_contents(history, message, attachments)
        last_exc: Optional[Exception] = None
        for model_name in self._fallback_models():
            yielded_any = False
            try:
                stream = client.models.generate_content_stream(
                    model=model_name,
                    contents=contents,
                    config=types.GenerateContentConfig(
                        system_instruction=system_instruction,
                        temperature=0.7,
                    ),
                )
                for chunk in stream:
                    text = getattr(chunk, "text", None)
                    if text:
                        yielded_any = True
                        yield text
                return
            except Exception as exc:
                last_exc = exc
                err_str = str(exc)
                if not yielded_any and ("503" in err_str or "UNAVAILABLE" in err_str or "429" in err_str):
                    logger.warning("Streaming model %s unavailable (%s), trying fallback...", model_name, err_str[:120])
                    continue
                raise
        if last_exc:
            raise last_exc

    def generate_image(self, prompt: str, aspect_ratio: str = "1:1") -> Dict[str, Any]:
        """
        Attempt real image generation via google-genai (Gemini image or Imagen model).
        Returns a dict with image_data_url or clear configuration/quota error details.
        """
        client = self._get_client()
        try:
            if "imagen" in self.image_model.lower():
                result = client.models.generate_images(
                    model=self.image_model,
                    prompt=prompt,
                    config=types.GenerateImagesConfig(
                        number_of_images=1,
                        aspect_ratio=aspect_ratio,
                    ),
                )
                generated = getattr(result, "generated_images", None) or []
                if generated and getattr(generated[0], "image", None):
                    img_bytes = generated[0].image.image_bytes
                    b64 = base64.b64encode(img_bytes).decode("utf-8")
                    return {
                        "generated": True,
                        "image_data_url": f"data:image/png;base64,{b64}",
                        "model": self.image_model,
                    }
            else:
                result = client.models.generate_content(
                    model=self.image_model,
                    contents=f"{prompt} (Aspect ratio: {aspect_ratio})",
                    config=types.GenerateContentConfig(response_modalities=["IMAGE", "TEXT"]),
                )
                candidates = getattr(result, "candidates", None) or []
                for cand in candidates:
                    for part in getattr(getattr(cand, "content", None), "parts", []) or []:
                        inline = getattr(part, "inline_data", None)
                        if inline and getattr(inline, "data", None):
                            mime = inline.mime_type or "image/png"
                            b64 = base64.b64encode(inline.data).decode("utf-8")
                            return {
                                "generated": True,
                                "image_data_url": f"data:{mime};base64,{b64}",
                                "model": self.image_model,
                            }
            return {
                "generated": False,
                "reason": "The configured image model returned no image bytes.",
            }
        except Exception as exc:
            logger.warning("Image generation unavailable: %s", exc)
            return {
                "generated": False,
                "reason": str(exc),
            }

    def improve_prompt(
        self,
        original_prompt: str,
        context: str = "",
        tone: str = "detailed",
        variation_hint: str = "",
    ) -> Dict[str, Any]:
        """Transform a simple user prompt into context-rich, structured prompt variations."""
        client = self._get_client()
        system_instruction = (
            "You are Luffy AI's Smart Prompt Engineering Specialist. "
            "Transform simple or vague user ideas into clear, high-impact, structured AI prompts. "
            "Always return valid JSON with keys: "
            '"context_summary" (1-2 sentences describing added context and intent), '
            '"improved_prompt" (the primary polished prompt ready to send to an AI assistant), and '
            '"suggestions" (an array of exactly 3 distinct improved prompt variants: '
            "1: Comprehensive & Structured, 2: Step-by-Step Beginner Friendly, 3: Concise Actionable Expert)."
        )
        user_payload = (
            f"Original User Input: {original_prompt.strip()}\n"
            f"Requested Style/Tone: {tone}\n"
            f"Extra User Context: {context.strip() or 'None provided — infer helpful domain context automatically.'}\n"
        )
        if variation_hint:
            user_payload += f"Variation Instruction: {variation_hint}\n"
        user_payload += "\nRespond ONLY with raw JSON (no markdown fences)."

        last_exc: Optional[Exception] = None
        for model_name in self._fallback_models():
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=user_payload,
                    config=types.GenerateContentConfig(
                        system_instruction=system_instruction,
                        temperature=0.85 if variation_hint else 0.7,
                        response_mime_type="application/json",
                    ),
                )
                raw = (response.text or "").strip()
                cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.IGNORECASE | re.DOTALL).strip()
                parsed = json.loads(cleaned)
                suggestions = [str(s).strip() for s in (parsed.get("suggestions") or []) if str(s).strip()]
                improved = str(parsed.get("improved_prompt") or "").strip() or (
                    suggestions[0] if suggestions else original_prompt
                )
                if improved and improved not in suggestions:
                    suggestions.insert(0, improved)
                if not suggestions:
                    suggestions = [improved]
                return {
                    "improved_prompt": improved,
                    "suggestions": suggestions[:4],
                    "context_summary": str(parsed.get("context_summary") or "").strip()
                    or "Added structured scope, role clarity, and practical output expectations.",
                }
            except Exception as exc:
                last_exc = exc
                err_str = str(exc)
                if "503" in err_str or "UNAVAILABLE" in err_str or "429" in err_str:
                    logger.warning("Prompt improver model %s unavailable (%s), trying fallback...", model_name, err_str[:120])
                    continue
                if isinstance(exc, json.JSONDecodeError) and raw:
                    return {
                        "improved_prompt": raw,
                        "suggestions": [raw],
                        "context_summary": "Enhanced prompt generated from your original idea.",
                    }
                raise
        raise last_exc or RuntimeError("All Gemini models failed for prompt improvement.")


def get_gemini_service() -> GeminiService:
    return GeminiService()
