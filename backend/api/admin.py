"""
Admin API: PDF upload, policy version management, ingestion control.
"""
import os
import uuid
import shutil
from datetime import datetime, UTC

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from pydantic import BaseModel
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
import structlog

from database import get_db
from models import User, PolicyVersion, PolicyVersionStatus, PolicyDocument
from api.auth import require_admin
from rag.ingestor import purge_collection
from worker.tasks import ingest_version_task
from config import get_settings

logger = structlog.get_logger(__name__)
settings = get_settings()
router = APIRouter(prefix="/api/admin", tags=["admin"])


# ─── Schemas ──────────────────────────────────────────────────────────────────

class VersionOut(BaseModel):
    id: str
    name: str
    year: int
    status: str
    file_count: int
    total_chunks: int
    ingestion_progress: int
    error_message: str | None
    created_by: str
    created_at: str
    activated_at: str | None

    class Config:
        from_attributes = True


# ─── Routes ───────────────────────────────────────────────────────────────────

@router.post("/versions/upload", status_code=201)
async def upload_policy_version(
    name: str = Form(...),
    year: int = Form(...),
    files: list[UploadFile] = File(...),
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """
    Upload PDFs to create a new policy version.
    Files are stored on disk; ingestion is triggered separately.
    """
    # Validate files
    for f in files:
        if not f.filename.lower().endswith(".pdf"):
            raise HTTPException(status_code=400, detail=f"Only PDF files allowed: {f.filename}")
        if f.size and f.size > settings.max_upload_size_mb * 1024 * 1024:
            raise HTTPException(status_code=413, detail=f"File too large: {f.filename}")

    # Create version record
    version_id = uuid.uuid4()
    collection_name = f"policy_{version_id.hex}"  # Safe ChromaDB collection name

    version = PolicyVersion(
        id=version_id,
        name=name,
        year=year,
        status=PolicyVersionStatus.READY,
        chroma_collection=collection_name,
        file_count=len(files),
        created_by=admin.email,
    )
    db.add(version)
    await db.flush()

    # Save PDFs to disk
    version_dir = os.path.join(settings.pdf_storage_path, str(version_id))
    os.makedirs(version_dir, exist_ok=True)

    for upload in files:
        safe_name = f"{uuid.uuid4().hex}.pdf"
        file_path = os.path.join(version_dir, safe_name)

        with open(file_path, "wb") as f:
            content = await upload.read()
            f.write(content)

        doc = PolicyDocument(
            version_id=version_id,
            original_filename=upload.filename,
            stored_filename=safe_name,
            file_size_bytes=len(content),
        )
        db.add(doc)

    await db.commit()
    logger.info("Version uploaded", version_id=str(version_id), files=len(files))

    return {
        "version_id": str(version_id),
        "name": name,
        "file_count": len(files),
        "message": "Upload successful. Use POST /api/admin/versions/{id}/ingest to start ingestion."
    }


@router.post("/versions/{version_id}/ingest")
async def start_ingestion(
    version_id: str,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Trigger background PDF ingestion for a version."""
    result = await db.execute(
        select(PolicyVersion).where(PolicyVersion.id == uuid.UUID(version_id))
    )
    version = result.scalar_one_or_none()
    if not version:
        raise HTTPException(status_code=404, detail="Version not found")

    if version.status == PolicyVersionStatus.INGESTING:
        raise HTTPException(status_code=409, detail="Ingestion already in progress")

    if version.status == PolicyVersionStatus.ACTIVE:
        raise HTTPException(status_code=409, detail="Cannot re-ingest active version")

    # Dispatch Celery task
    task = ingest_version_task.delay(version_id)

    await db.execute(
        update(PolicyVersion)
        .where(PolicyVersion.id == uuid.UUID(version_id))
        .values(
            status=PolicyVersionStatus.INGESTING,
            ingestion_job_id=task.id,
            ingestion_progress=0,
        )
    )
    await db.commit()

    return {"task_id": task.id, "message": "Ingestion started"}


@router.post("/versions/{version_id}/activate")
async def activate_version(
    version_id: str,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """
    Activate a READY version as the current policy source.
    Previous ACTIVE version becomes ARCHIVED.
    Does NOT purge old data — use /purge for that.
    """
    result = await db.execute(
        select(PolicyVersion).where(PolicyVersion.id == uuid.UUID(version_id))
    )
    version = result.scalar_one_or_none()

    if not version:
        raise HTTPException(status_code=404, detail="Version not found")
    if version.status != PolicyVersionStatus.READY:
        raise HTTPException(
            status_code=400,
            detail=f"Version must be in READY state (current: {version.status.value})"
        )

    # Archive current active version
    await db.execute(
        update(PolicyVersion)
        .where(PolicyVersion.status == PolicyVersionStatus.ACTIVE)
        .values(status=PolicyVersionStatus.ARCHIVED)
    )

    # Activate new version
    await db.execute(
        update(PolicyVersion)
        .where(PolicyVersion.id == uuid.UUID(version_id))
        .values(status=PolicyVersionStatus.ACTIVE, activated_at=datetime.now(UTC))
    )
    await db.commit()

    logger.info("Version activated", version_id=version_id)
    return {"message": f"Version '{version.name}' is now active"}


@router.delete("/versions/{version_id}/purge", status_code=200)
async def purge_version(
    version_id: str,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """
    PERMANENTLY delete an ARCHIVED version's vector data and PDF files.
    THIS IS IRREVERSIBLE. The AI will never access this data again.
    """
    result = await db.execute(
        select(PolicyVersion).where(PolicyVersion.id == uuid.UUID(version_id))
    )
    version = result.scalar_one_or_none()

    if not version:
        raise HTTPException(status_code=404, detail="Version not found")
    if version.status == PolicyVersionStatus.ACTIVE:
        raise HTTPException(status_code=400, detail="Cannot purge the ACTIVE version")

    # Delete from ChromaDB
    purge_collection(version.chroma_collection)

    # Delete PDF files from disk
    version_dir = os.path.join(settings.pdf_storage_path, str(version_id))
    if os.path.exists(version_dir):
        shutil.rmtree(version_dir)

    # Delete DB records
    await db.delete(version)
    await db.commit()

    logger.info("Version purged", version_id=version_id)
    return {"message": f"Version '{version.name}' has been permanently deleted"}


@router.get("/versions", response_model=list[VersionOut])
async def list_versions(
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """List all policy versions with their status."""
    result = await db.execute(
        select(PolicyVersion).order_by(PolicyVersion.created_at.desc())
    )
    versions = result.scalars().all()
    return [
        VersionOut(
            id=str(v.id),
            name=v.name,
            year=v.year,
            status=v.status.value,
            file_count=v.file_count,
            total_chunks=v.total_chunks,
            ingestion_progress=v.ingestion_progress,
            error_message=v.error_message,
            created_by=v.created_by,
            created_at=v.created_at.isoformat(),
            activated_at=v.activated_at.isoformat() if v.activated_at else None,
        )
        for v in versions
    ]


@router.get("/versions/{version_id}/status")
async def get_version_status(
    version_id: str,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Poll ingestion progress for a specific version."""
    result = await db.execute(
        select(PolicyVersion).where(PolicyVersion.id == uuid.UUID(version_id))
    )
    version = result.scalar_one_or_none()
    if not version:
        raise HTTPException(status_code=404, detail="Version not found")

    return {
        "status": version.status.value,
        "progress": version.ingestion_progress,
        "total_chunks": version.total_chunks,
        "error": version.error_message,
    }
