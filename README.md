# LUFFY AI — Complete AI Chatbot Web Application

A full-stack AI chatbot and productivity workspace built with **React + Tailwind CSS + Framer Motion + Firebase Authentication** on the frontend and **Python FastAPI + MongoDB Atlas + Google Gemini API (`google-genai`) + Firebase Admin SDK** on the backend, styled faithfully from Google Stitch Project `11037917985265657185` (*Luffy AI — Obsidian & Gold*).

---

## Project Folder Structure

```text
Chatbot/
├── ezgif-frame-001.jpg ... 240.jpg   # Preserved workspace mascot frames
├── .env.example                      # Root environment template
├── README.md
├── backend/
│   ├── .env.example                  # Backend secrets template
│   ├── requirements.txt
│   ├── app/
│   │   ├── main.py                   # FastAPI entrypoint & /api/health
│   │   ├── config.py                 # Pydantic settings
│   │   ├── database.py               # MongoDB connection & 6-collection indexes
│   │   ├── middleware/auth.py        # Firebase Admin ID token verification
│   │   ├── models/schemas.py         # Pydantic request/response schemas
│   │   ├── services/
│   │   │   ├── gemini_service.py     # Reusable google-genai service (streaming, tools, Imagen)
│   │   │   ├── file_parser.py        # PDF, CSV, and code/text extractor
│   │   │   └── analytics_tracker.py  # Real MongoDB usage & topic tracking
│   │   └── routers/
│   │       ├── auth.py               # /api/auth/sync & /api/auth/me
│   │       ├── conversations.py      # CRUD, search, pin, favourite, rename
│   │       ├── chat.py               # /message, SSE /stream, /regenerate, /feedback
│   │       ├── tools.py              # 10 specialized AI tools + favourites
│   │       ├── settings.py           # Profile & UserSettings CRUD
│   │       └── analytics.py          # MongoDB aggregations for KPIs & charts
│   └── tests/
│       ├── conftest.py
│       └── test_api.py
└── frontend/
    ├── .env.example                  # Frontend Firebase & welcome asset template
    ├── index.html
    ├── package.json
    ├── tailwind.config.js            # Exact Stitch Obsidian & Gold design tokens
    ├── public/assets/
    │   ├── luffy-logo.jpg            # Official Stitch Luffy AI logo
    │   ├── login-bg.jpg              # Stitch neural background
    │   ├── default-avatar.jpg
    │   ├── studio-sample.jpg
    │   └── welcome-frames/           # Curated frames for fallback intro sequence
    └── src/
        ├── App.jsx
        ├── config/firebase.js
        ├── config/toolsConfig.js
        ├── context/AuthContext.jsx
        ├── services/api.js
        ├── components/
        └── pages/
```

---

## Setup Instructions

### 1. Backend Configuration (`backend/`)

1. Copy `backend/.env.example` to `backend/.env` and fill in:
   - `GEMINI_API_KEY`: Your Google Gemini API key from Google AI Studio.
   - `GEMINI_MODEL`: e.g. `gemini-2.5-flash`
   - `MONGODB_URI`: Your MongoDB Atlas connection string.
   - `FIREBASE_SERVICE_ACCOUNT_PATH` (or `FIREBASE_SERVICE_ACCOUNT_JSON`): Path to your Firebase Admin SDK service account JSON file.
2. Run the backend:
   ```powershell
   cd backend
   .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
   ```

### 2. Frontend Configuration (`frontend/`)

1. Copy `frontend/.env.example` to `frontend/.env` and fill in your `VITE_FIREBASE_*` keys from Firebase Console -> Project Settings -> Web App.
2. Run the frontend:
   ```powershell
   cd frontend
   npm run dev
   ```

### 3. Welcome Video / Reference Photo Customization

- **To use your personal photo** as the fallback cinematic intro visual, save your photo at `frontend/public/assets/welcome-photo.jpg` (or set `VITE_WELCOME_PHOTO_URL`).
- **To use an AI-generated MP4 welcome video** (e.g. generated via Google Veo, Runway Gen-3, Luma Dream Machine, or Kling using your reference photo), save the MP4 at `frontend/public/assets/welcome-intro.mp4` (or set `VITE_WELCOME_VIDEO_URL`). The `WelcomeIntroPage` automatically plays the MP4 with muted autoplay, play/pause, mute/unmute, Skip Intro, and auto-advance to Login upon completion.

---

## Running Automated Tests

### Backend Tests (`pytest`)
```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```

### Frontend Tests (`vitest`) & Production Build
```powershell
cd frontend
npm test
npm run build
```
