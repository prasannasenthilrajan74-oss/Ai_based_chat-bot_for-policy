"""
PDF ingestion pipeline.

Extracts text from PDFs using PyMuPDF, chunks it semantically,
generates embeddings via Ollama, and stores in ChromaDB under
a versioned collection. Supports progress callbacks for the admin UI.
"""
import os
import uuid
import asyncio
from pathlib import Path
from typing import Callable, Awaitable
import structlog

import fitz  # PyMuPDF
import chromadb
from chromadb.config import Settings as ChromaSettings

from llama_index.core import Document, VectorStoreIndex, StorageContext
from llama_index.core.node_parser import SentenceSplitter
from llama_index.vector_stores.chroma import ChromaVectorStore
from llama_index.embeddings.ollama import OllamaEmbedding

from config import get_settings

logger = structlog.get_logger(__name__)
settings = get_settings()

# ─── ChromaDB client (shared) ─────────────────────────────────────────────────

def get_chroma_client() -> chromadb.HttpClient:
    return chromadb.HttpClient(
        host=settings.chroma_host,
        port=settings.chroma_port,
        settings=ChromaSettings(anonymized_telemetry=False),
    )


# ─── Embedding model (shared, lazy init) ──────────────────────────────────────

_embed_model: OllamaEmbedding | None = None

def get_embed_model() -> OllamaEmbedding:
    global _embed_model
    if _embed_model is None:
        _embed_model = OllamaEmbedding(
            model_name=settings.embed_model,
            base_url=settings.ollama_host,
            embed_batch_size=32,
        )
    return _embed_model


# ─── PDF Text Extraction ───────────────────────────────────────────────────────

def extract_text_from_pdf(pdf_path: str) -> tuple[list[str], int]:
    """
    Extract clean text from each page of a PDF.
    Returns (list_of_page_texts, total_page_count).
    Never exposes the filename in the extracted content.
    """
    texts = []
    doc = fitz.open(pdf_path)
    page_count = len(doc)

    for page in doc:
        # Extract text with reading order preserved
        text = page.get_text("text", sort=True)
        # Clean up: remove excessive whitespace, keep structure
        lines = [line.strip() for line in text.splitlines() if line.strip()]
        cleaned = "\n".join(lines)
        if cleaned:
            texts.append(cleaned)

    doc.close()
    return texts, page_count


# ─── Main Ingestion Function ───────────────────────────────────────────────────

async def ingest_pdf_version(
    version_id: str,
    collection_name: str,
    pdf_paths: list[str],
    progress_callback: Callable[[int, str], Awaitable[None]] | None = None,
) -> dict:
    """
    Ingest a list of PDFs into a new ChromaDB collection.

    Args:
        version_id:        PolicyVersion UUID (for metadata tagging)
        collection_name:   Unique ChromaDB collection name for this version
        pdf_paths:         List of absolute paths to PDF files
        progress_callback: Async callback(percent: int, message: str)

    Returns:
        {"total_chunks": int, "file_count": int, "page_count": int}
    """
    logger.info("Starting ingestion", version_id=version_id, file_count=len(pdf_paths))

    chroma_client = get_chroma_client()
    embed_model = get_embed_model()

    # Delete existing collection if it exists (safety)
    try:
        chroma_client.delete_collection(collection_name)
        logger.info("Deleted existing collection", name=collection_name)
    except Exception:
        pass

    # Create fresh collection
    chroma_collection = chroma_client.create_collection(
        name=collection_name,
        metadata={"version_id": version_id},
    )

    vector_store = ChromaVectorStore(chroma_collection=chroma_collection)
    storage_context = StorageContext.from_defaults(vector_store=vector_store)

    splitter = SentenceSplitter(
        chunk_size=512,
        chunk_overlap=64,
        paragraph_separator="\n\n",
    )

    all_documents: list[Document] = []
    total_pages = 0
    total_files = len(pdf_paths)

    for idx, pdf_path in enumerate(pdf_paths):
        if progress_callback:
            pct = int((idx / total_files) * 70)  # 0–70% for extraction
            await progress_callback(pct, f"Extracting text from file {idx + 1}/{total_files}")

        logger.info("Extracting PDF", path=pdf_path, index=idx)
        page_texts, page_count = extract_text_from_pdf(pdf_path)
        total_pages += page_count

        # Create LlamaIndex documents — NO filename in metadata exposed to LLM
        for page_idx, page_text in enumerate(page_texts):
            doc = Document(
                text=page_text,
                metadata={
                    "version_id": version_id,
                    # Deliberately omit: file_name, source, page_number
                    # This ensures LLM cannot see or repeat source info
                    "doc_index": idx,
                    "page_index": page_idx,
                },
                excluded_llm_metadata_keys=["version_id", "doc_index", "page_index"],
                excluded_embed_metadata_keys=["version_id", "doc_index", "page_index"],
            )
            all_documents.append(doc)

    if progress_callback:
        await progress_callback(75, "Generating embeddings and indexing...")

    logger.info("Building vector index", document_count=len(all_documents))

    # Build index (generates embeddings + stores in ChromaDB)
    # Run in thread pool to not block the event loop
    loop = asyncio.get_event_loop()
    index = await loop.run_in_executor(
        None,
        lambda: VectorStoreIndex.from_documents(
            all_documents,
            storage_context=storage_context,
            embed_model=embed_model,
            transformations=[splitter],
            show_progress=True,
        )
    )

    # Count actual chunks stored
    total_chunks = chroma_collection.count()

    if progress_callback:
        await progress_callback(100, f"Ingestion complete. {total_chunks} chunks indexed.")

    logger.info(
        "Ingestion complete",
        version_id=version_id,
        chunks=total_chunks,
        pages=total_pages,
        files=total_files,
    )

    return {
        "total_chunks": total_chunks,
        "file_count": total_files,
        "page_count": total_pages,
    }


# ─── Purge Old Collection ──────────────────────────────────────────────────────

def purge_collection(collection_name: str) -> bool:
    """
    Permanently delete a ChromaDB collection.
    Called when old policy versions are no longer needed.
    This operation is IRREVERSIBLE.
    """
    try:
        chroma_client = get_chroma_client()
        chroma_client.delete_collection(collection_name)
        logger.info("Purged collection", name=collection_name)
        return True
    except Exception as e:
        logger.error("Failed to purge collection", name=collection_name, error=str(e))
        return False
