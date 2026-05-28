"""
Chat API: streaming chat endpoint + history management.
Uses SSE (Server-Sent Events) for real-time streaming.
"""
import json
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import select, delete
from sqlalchemy.ext.asyncio import AsyncSession
import structlog

from database import get_db
from models import User, ChatSession, ChatMessage, MessageRole, PolicyVersion, PolicyVersionStatus
from api.auth import get_current_user
from rag.pipeline import run_rag_pipeline
from config import get_settings

logger = structlog.get_logger(__name__)
settings = get_settings()
router = APIRouter(prefix="/api/chat", tags=["chat"])


# ─── Schemas ──────────────────────────────────────────────────────────────────

class ChatRequest(BaseModel):
    message: str
    session_id: str | None = None


class SessionOut(BaseModel):
    id: str
    title: str
    created_at: str
    message_count: int = 0


class MessageOut(BaseModel):
    id: str
    role: str
    content: str
    created_at: str


# ─── Helpers ──────────────────────────────────────────────────────────────────

async def get_active_collection(db: AsyncSession) -> str:
    """Get the ChromaDB collection name for the currently active policy version."""
    result = await db.execute(
        select(PolicyVersion)
        .where(PolicyVersion.status == PolicyVersionStatus.ACTIVE)
        .order_by(PolicyVersion.activated_at.desc())
        .limit(1)
    )
    version = result.scalar_one_or_none()
    if not version:
        raise HTTPException(
            status_code=503,
            detail="No active policy version found. Please contact your administrator."
        )
    return version.chroma_collection


# ─── Routes ───────────────────────────────────────────────────────────────────

@router.post("/stream")
async def stream_chat(
    payload: ChatRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Primary chat endpoint — streams the AI response via SSE.
    Creates or continues a chat session.
    """
    if not payload.message.strip():
        raise HTTPException(status_code=400, detail="Message cannot be empty")

    # Get or create session
    session = None
    if payload.session_id:
        result = await db.execute(
            select(ChatSession).where(
                ChatSession.id == uuid.UUID(payload.session_id),
                ChatSession.user_id == current_user.id,
            )
        )
        session = result.scalar_one_or_none()

    if not session:
        session = ChatSession(
            user_id=current_user.id,
            title=payload.message[:60] + ("..." if len(payload.message) > 60 else ""),
        )
        db.add(session)
        await db.flush()

    # Save user message
    user_msg = ChatMessage(
        session_id=session.id,
        role=MessageRole.USER,
        content=payload.message,
    )
    db.add(user_msg)
    await db.commit()
    await db.refresh(session)

    # Get active collection
    collection_name = await get_active_collection(db)

    session_id_str = str(session.id)
    query = payload.message

    async def event_stream():
        """SSE generator: streams tokens and saves completed response."""
        full_response = []

        # Send session info first
        yield f"data: {json.dumps({'type': 'session', 'session_id': session_id_str})}\n\n"

        try:
            async for token in run_rag_pipeline(query, collection_name):
                full_response.append(token)
                event = json.dumps({"type": "token", "content": token})
                yield f"data: {event}\n\n"

        except Exception as e:
            logger.error("Streaming error", error=str(e))
            error_msg = "An error occurred while generating the response. Please try again."
            full_response.append(error_msg)
            yield f"data: {json.dumps({'type': 'error', 'content': error_msg})}\n\n"

        # Save assistant response to DB
        try:
            complete_response = "".join(full_response)
            async with db.begin_nested():
                assistant_msg = ChatMessage(
                    session_id=uuid.UUID(session_id_str),
                    role=MessageRole.ASSISTANT,
                    content=complete_response,
                )
                db.add(assistant_msg)
            await db.commit()
        except Exception as e:
            logger.error("Failed to save assistant message", error=str(e))

        yield f"data: {json.dumps({'type': 'done'})}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@router.get("/sessions", response_model=list[SessionOut])
async def get_sessions(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get all chat sessions for the current user."""
    result = await db.execute(
        select(ChatSession)
        .where(ChatSession.user_id == current_user.id)
        .order_by(ChatSession.updated_at.desc())
    )
    sessions = result.scalars().all()
    return [
        SessionOut(
            id=str(s.id),
            title=s.title,
            created_at=s.created_at.isoformat(),
        )
        for s in sessions
    ]


@router.get("/sessions/{session_id}/messages", response_model=list[MessageOut])
async def get_session_messages(
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get all messages in a specific chat session."""
    result = await db.execute(
        select(ChatSession).where(
            ChatSession.id == uuid.UUID(session_id),
            ChatSession.user_id == current_user.id,
        )
    )
    session = result.scalar_one_or_none()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    result = await db.execute(
        select(ChatMessage)
        .where(ChatMessage.session_id == uuid.UUID(session_id))
        .order_by(ChatMessage.created_at)
    )
    messages = result.scalars().all()
    return [
        MessageOut(
            id=str(m.id),
            role=m.role.value,
            content=m.content,
            created_at=m.created_at.isoformat(),
        )
        for m in messages
    ]


@router.delete("/sessions/{session_id}", status_code=204)
async def delete_session(
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete a chat session and all its messages."""
    result = await db.execute(
        select(ChatSession).where(
            ChatSession.id == uuid.UUID(session_id),
            ChatSession.user_id == current_user.id,
        )
    )
    session = result.scalar_one_or_none()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    await db.delete(session)
    await db.commit()
