import io
import csv
from typing import Tuple
from pypdf import PdfReader

TEXT_MIME_PREFIXES = ("text/", "application/json", "application/javascript", "application/xml")
TEXT_EXTENSIONS = {".txt", ".md", ".py", ".js", ".jsx", ".ts", ".tsx", ".json", ".csv", ".sql", ".html", ".css", ".yml", ".yaml", ".log"}


def extract_file_content(filename: str, mime_type: str, data: bytes, max_chars: int = 24000) -> Tuple[str, bool]:
    """
    Extract readable text from uploaded files (PDF, CSV, plain text / code).
    Returns (extracted_text, is_binary_image).
    """
    lower_name = (filename or "").lower()

    if mime_type.startswith("image/"):
        return "", True

    if lower_name.endswith(".pdf") or mime_type == "application/pdf":
        reader = PdfReader(io.BytesIO(data))
        pages = []
        for idx, page in enumerate(reader.pages, start=1):
            text = (page.extract_text() or "").strip()
            if text:
                pages.append(f"[Page {idx}]\n{text}")
        joined = "\n\n".join(pages)
        if not joined:
            joined = "(No extractable text found in PDF; it may be scanned or image-based.)"
        return joined[:max_chars], False

    if lower_name.endswith(".csv") or mime_type == "text/csv":
        decoded = data.decode("utf-8", errors="replace")
        rows = list(csv.reader(io.StringIO(decoded)))
        preview_lines = [",".join(r) for r in rows[:120]]
        summary = f"CSV File ({len(rows)} rows):\n" + "\n".join(preview_lines)
        return summary[:max_chars], False

    is_text = any(mime_type.startswith(p) for p in TEXT_MIME_PREFIXES) or any(
        lower_name.endswith(ext) for ext in TEXT_EXTENSIONS
    )
    if is_text:
        decoded = data.decode("utf-8", errors="replace")
        return decoded[:max_chars], False

    return f"(Attached binary file '{filename}' of type '{mime_type}', {len(data)} bytes.)", False
