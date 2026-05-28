"""
Vector retriever: finds relevant context chunks for a user query.
Uses the ACTIVE policy version's ChromaDB collection.
"""
import asyncio
import structlog

import chromadb
from chromadb.config import Settings as ChromaSettings

from llama_index.core import VectorStoreIndex
from llama_index.core.retrievers import VectorIndexRetriever
from llama_index.core.postprocessor import SimilarityPostprocessor
from llama_index.vector_stores.chroma import ChromaVectorStore
from llama_index.core import StorageContext

from rag.ingestor import get_chroma_client, get_embed_model
from config import get_settings

logger = structlog.get_logger(__name__)
settings = get_settings()


async def retrieve_context(
    query: str,
    collection_name: str,
    top_k: int | None = None,
) -> list[str]:
    """
    Retrieve the most relevant policy text chunks for a given query.

    Args:
        query:           The user's question
        collection_name: The active ChromaDB collection name
        top_k:           Number of chunks to retrieve (default from settings)

    Returns:
        List of text strings (no metadata, no filenames).
        Empty list if nothing relevant is found.
    """
    k = top_k or settings.rag_top_k
    embed_model = get_embed_model()

    try:
        loop = asyncio.get_event_loop()

        def _retrieve():
            chroma_client = get_chroma_client()
            chroma_collection = chroma_client.get_collection(collection_name)

            vector_store = ChromaVectorStore(chroma_collection=chroma_collection)
            storage_context = StorageContext.from_defaults(vector_store=vector_store)

            index = VectorStoreIndex.from_vector_store(
                vector_store=vector_store,
                embed_model=embed_model,
            )

            retriever = VectorIndexRetriever(
                index=index,
                similarity_top_k=k,
                embed_model=embed_model,
            )

            # Post-process: filter out low-similarity nodes
            postprocessor = SimilarityPostprocessor(
                similarity_cutoff=settings.rag_similarity_threshold
            )

            nodes = retriever.retrieve(query)
            nodes = postprocessor.postprocess_nodes(nodes)

            # Return only text content — strip all metadata
            return [node.get_content(metadata_mode="none") for node in nodes]

        chunks = await loop.run_in_executor(None, _retrieve)
        logger.info("Retrieved chunks", query_len=len(query), chunk_count=len(chunks))
        return chunks

    except Exception as e:
        logger.error("Retrieval failed", error=str(e))
        return []
