"""
Celery application and background tasks.
"""
import asyncio
import os
import uuid
from celery import Celery
from sqlalchemy import create_engine, update
from sqlalchemy.orm import Session
import structlog

from config import get_settings

logger = structlog.get_logger(__name__)
settings = get_settings()

# Synchronous DB URL for Celery (no asyncpg)
SYNC_DB_URL = settings.database_url.replace("+asyncpg", "")

celery_app = Celery(
    "chatbot_worker",
    broker=settings.redis_url,
    backend=settings.redis_url,
)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    task_track_started=True,
    worker_prefetch_multiplier=1,
    task_acks_late=True,
)


def get_sync_db():
    engine = create_engine(SYNC_DB_URL, pool_pre_ping=True)
    return engine


@celery_app.task(bind=True, name="worker.tasks.ingest_version_task")
def ingest_version_task(self, version_id: str):
    """
    Background Celery task: ingest all PDFs for a given PolicyVersion.
    Updates progress in the database as it goes.
    """
    from models.models import PolicyVersion, PolicyVersionStatus, PolicyDocument
    from rag.ingestor import ingest_pdf_version

    engine = get_sync_db()

    def update_progress(version_id: str, progress: int, message: str = ""):
        with Session(engine) as db:
            db.execute(
                update(PolicyVersion)
                .where(PolicyVersion.id == uuid.UUID(version_id))
                .values(ingestion_progress=progress)
            )
            db.commit()

    def update_status(version_id: str, status, error: str | None = None, **kwargs):
        with Session(engine) as db:
            values = {"status": status}
            if error:
                values["error_message"] = error
            values.update(kwargs)
            db.execute(
                update(PolicyVersion)
                .where(PolicyVersion.id == uuid.UUID(version_id))
                .values(**values)
            )
            db.commit()

    try:
        # Mark as ingesting
        update_status(version_id, PolicyVersionStatus.INGESTING)

        # Load version + documents from DB
        with Session(engine) as db:
            version = db.get(PolicyVersion, uuid.UUID(version_id))
            if not version:
                logger.error("Version not found", version_id=version_id)
                return

            collection_name = version.chroma_collection
            docs = db.query(PolicyDocument).filter(
                PolicyDocument.version_id == uuid.UUID(version_id)
            ).all()

            pdf_paths = [
                os.path.join(settings.pdf_storage_path, version_id, doc.stored_filename)
                for doc in docs
            ]

        # Run async ingestion in sync context
        async def _run():
            async def progress_cb(pct: int, msg: str):
                update_progress(version_id, pct, msg)
                self.update_state(state="PROGRESS", meta={"progress": pct, "message": msg})

            return await ingest_pdf_version(
                version_id=version_id,
                collection_name=collection_name,
                pdf_paths=pdf_paths,
                progress_callback=progress_cb,
            )

        result = asyncio.run(_run())

        # Update DB with final stats
        update_status(
            version_id,
            PolicyVersionStatus.READY,
            total_chunks=result["total_chunks"],
            ingestion_progress=100,
        )

        logger.info("Ingestion task completed", version_id=version_id, result=result)
        return result

    except Exception as e:
        logger.error("Ingestion task failed", version_id=version_id, error=str(e))
        update_status(version_id, PolicyVersionStatus.FAILED, error=str(e))
        raise
