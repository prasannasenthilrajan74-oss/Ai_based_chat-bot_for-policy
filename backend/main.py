"""
Main FastAPI application entry point.
Registers all routers, runs startup/shutdown hooks.
"""
import structlog
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from config import get_settings
from database import init_db, AsyncSessionLocal
from models import User, UserRole, PolicyVersion, PolicyVersionStatus
from api.auth import hash_password
from api import auth_router, chat_router, admin_router
from rag.llm_client import ensure_models_pulled

logger = structlog.get_logger(__name__)
settings = get_settings()


# ─── Startup / Shutdown ───────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application startup and shutdown."""
    logger.info("Starting Policy Chatbot API", company=settings.company_name)

    # Initialize database tables
    await init_db()
    logger.info("Database initialized")

    # Create first admin user if it doesn't exist
    from sqlalchemy import select
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(User).where(User.email == settings.first_admin_email)
        )
        if not result.scalar_one_or_none():
            admin = User(
                email=settings.first_admin_email,
                full_name="System Administrator",
                hashed_password=hash_password(settings.first_admin_password),
                role=UserRole.ADMIN,
            )
            db.add(admin)
            await db.commit()
            logger.info("Created first admin user", email=settings.first_admin_email)

    # Pull Ollama models in background (non-blocking)
    import asyncio
    asyncio.create_task(ensure_models_pulled())
    logger.info("Ollama model pull queued")

    yield  # Application runs here

    logger.info("Shutting down Policy Chatbot API")


# ─── App Setup ────────────────────────────────────────────────────────────────

app = FastAPI(
    title="Policy Assistant API",
    description="Internal AI-powered policy chatbot",
    version="1.0.0",
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    lifespan=lifespan,
)

# Middleware
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Restrict to office network IP range in production
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Routers
app.include_router(auth_router)
app.include_router(chat_router)
app.include_router(admin_router)


# ─── Health Endpoint ──────────────────────────────────────────────────────────

@app.get("/health")
async def health():
    from rag.llm_client import check_ollama_health
    ollama_ok = await check_ollama_health()
    return {
        "status": "ok",
        "ollama": "available" if ollama_ok else "pulling_models",
        "version": "1.0.0",
    }
