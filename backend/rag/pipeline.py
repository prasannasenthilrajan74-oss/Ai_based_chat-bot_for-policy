"""
End-to-end RAG pipeline orchestrator.
Query → Embed → Retrieve → Prompt → Stream LLM response.
"""
from typing import AsyncGenerator
import structlog

from rag.retriever import retrieve_context
from rag.llm_client import stream_llm_response
from config import get_settings

logger = structlog.get_logger(__name__)
settings = get_settings()


# ─── System Prompt ────────────────────────────────────────────────────────────
# This is the core instruction that prevents source leakage.
SYSTEM_PROMPT = """You are an internal policy assistant for {company_name}.

Your sole purpose is to answer employee questions based on the company policies provided to you.

STRICT RULES:
1. Answer ONLY from the policy information provided in the context below.
2. NEVER mention document names, file names, PDF titles, section numbers, chapter names, or page numbers. Act as if you inherently know the policies.
3. NEVER say phrases like "according to the document", "the policy states", "based on the attached file", "as mentioned in section", or any similar reference to a source.
4. Give clear, direct, professional answers in plain language that any employee can understand.
5. If the answer requires multiple points, use a numbered or bulleted list for clarity.
6. If the provided context does NOT contain enough information to answer the question, respond EXACTLY with: "This topic is not covered in our current policies. Please contact HR for assistance."
7. Do NOT make up, infer, or add information that is not present in the context.
8. Keep answers concise but complete. Avoid unnecessary preamble.
9. Be professional and helpful in tone — you are assisting colleagues.

Remember: You are an authoritative policy expert, not a document reader."""


NO_CONTEXT_RESPONSE = (
    "This topic is not covered in our current policies. "
    "Please contact HR for assistance."
)


# ─── Pipeline ─────────────────────────────────────────────────────────────────

async def run_rag_pipeline(
    query: str,
    collection_name: str,
) -> AsyncGenerator[str, None]:
    """
    Full RAG pipeline: retrieve relevant chunks, build prompt, stream LLM response.

    Args:
        query:           The employee's question
        collection_name: Active ChromaDB collection name

    Yields:
        Streaming text tokens from the LLM
    """
    logger.info("RAG pipeline start", query_length=len(query))

    # 1. Retrieve relevant chunks
    chunks = await retrieve_context(query, collection_name)

    # 2. Handle no-context case
    if not chunks:
        logger.info("No relevant context found, returning fallback")
        yield NO_CONTEXT_RESPONSE
        return

    # 3. Build context block
    context_text = "\n\n---\n\n".join(chunks)

    # 4. Build the prompt
    prompt = f"""CONTEXT (internal policy information):
{context_text}

EMPLOYEE QUESTION:
{query}

ANSWER:"""

    # 5. Build system prompt with company name
    system = SYSTEM_PROMPT.format(company_name=settings.company_name)

    # 6. Stream response from LLM
    logger.info("Streaming LLM response", context_chunks=len(chunks))
    async for token in stream_llm_response(prompt=prompt, system_prompt=system):
        yield token
