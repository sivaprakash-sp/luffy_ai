from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from .config import get_settings
from .database import close_db, get_db_status, init_db
from .middleware.auth import init_firebase_admin
from .routers import analytics, auth, chat, conversations, prompts, settings, tools, voice, workspaces
from .services.gemini_service import get_gemini_service


@asynccontextmanager
async def lifespan(_app: FastAPI):
    app_settings = get_settings()
    if app_settings.mongodb_uri or app_settings.mongodb_fallback_uri:
        try:
            init_db()
        except Exception as exc:
            print(f"[Startup Warning] MongoDB initialization deferred: {exc}")
    try:
        init_firebase_admin()
    except Exception as exc:
        print(f"[Startup Warning] Firebase Admin initialization deferred: {exc}")
    yield
    close_db()


def create_app() -> FastAPI:
    app_settings = get_settings()
    app = FastAPI(
        title=app_settings.app_name,
        version=app_settings.app_version,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=app_settings.cors_origin_list or ["*"],
        allow_origin_regex=r"https://.*\.vercel\.app",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(RuntimeError)
    async def runtime_error_handler(_request: Request, exc: RuntimeError):
        return JSONResponse(status_code=503, content={"detail": str(exc)})

    @app.get("/api/health")
    def health_check():
        gemini = get_gemini_service()
        db_ok, db_err, db_mode = get_db_status()
        if not db_ok and (app_settings.mongodb_uri or app_settings.mongodb_fallback_uri):
            try:
                init_db()
                db_ok, db_err, db_mode = get_db_status()
            except RuntimeError as exc:
                db_ok = False
                db_err = str(exc)
        return {
            "status": "ok",
            "service": "luffy-ai-backend",
            "gemini_configured": gemini.is_configured,
            "gemini_model": gemini.model,
            "mongodb_configured": bool(app_settings.mongodb_uri or app_settings.mongodb_fallback_uri),
            "mongodb_connected": db_ok,
            "mongodb_mode": db_mode,
            "mongodb_error": db_err,
            "firebase_configured": bool(
                app_settings.firebase_service_account_path
                or app_settings.firebase_service_account_json
                or app_settings.firebase_project_id
            ),
        }

    app.include_router(auth.router)
    app.include_router(conversations.router)
    app.include_router(chat.router)
    app.include_router(tools.router)
    app.include_router(voice.router)
    app.include_router(settings.router)
    app.include_router(analytics.router)
    app.include_router(workspaces.router)
    app.include_router(prompts.router)
    return app


app = create_app()
