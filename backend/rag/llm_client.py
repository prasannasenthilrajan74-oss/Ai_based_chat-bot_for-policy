"""
Async streaming Ollama LLM client.
Handles connection pooling for 200+ concurrent requests.
"""
import json
import asyncio
from typing import AsyncGenerator
import httpx
import structlog

from config import get_settings

logger = structlog.get_logger(__name__)
settings = get_settings()

# Shared async HTTP client with connection pooling
_http_client: httpx.AsyncClient | None = None


def get_http_client() -> httpx.AsyncClient:
    global _http_client
    if _http_client is None or _http_client.is_closed:
        _http_client = httpx.AsyncClient(
            base_url=settings.ollama_host,
            timeout=httpx.Timeout(
                connect=10.0,
                read=300.0,   # Long timeout for LLM streaming
                write=30.0,
                pool=5.0,
            ),
            limits=httpx.Limits(
                max_connections=300,       # Support 200+ concurrent
                max_keepalive_connections=100,
                keepalive_expiry=30.0,
            ),
        )
    return _http_client


async def stream_llm_response(
    prompt: str,
    system_prompt: str,
) -> AsyncGenerator[str, None]:
    """
    Stream tokens from Ollama LLM as they are generated.

    Yields:
        Individual text tokens as strings.
    """
    client = get_http_client()

    payload = {
        "model": settings.llm_model,
        "prompt": prompt,
        "system": system_prompt,
        "stream": True,
        "options": {
            "temperature": settings.llm_temperature,
            "num_ctx": settings.llm_context_window,
            "num_predict": settings.llm_max_new_tokens,
            "top_p": 0.9,
            "repeat_penalty": 1.1,
        },
    }

    try:
        async with client.stream("POST", "/api/generate", json=payload) as response:
            response.raise_for_status()
            async for line in response.aiter_lines():
                if not line.strip():
                    continue
                try:
                    data = json.loads(line)
                    token = data.get("response", "")
                    if token:
                        yield token
                    if data.get("done", False):
                        break
                except json.JSONDecodeError:
                    continue

    except httpx.TimeoutException:
        logger.warning("LLM request timed out")
        yield "\n\n[Response timed out. Please try again.]"
    except httpx.HTTPStatusError as e:
        logger.error("LLM HTTP error", status=e.response.status_code)
        yield "\n\n[The AI service is temporarily unavailable. Please try again shortly.]"
    except Exception as e:
        logger.error("LLM unexpected error", error=str(e))
        yield "\n\n[An error occurred. Please try again.]"


async def check_ollama_health() -> bool:
    """Check if Ollama is running and the model is available."""
    try:
        client = get_http_client()
        resp = await client.get("/api/tags", timeout=5.0)
        if resp.status_code == 200:
            models = [m["name"] for m in resp.json().get("models", [])]
            return any(settings.llm_model in m for m in models)
        return False
    except Exception:
        return False


async def ensure_models_pulled() -> None:
    """Pull required Ollama models if not already present."""
    client = get_http_client()

    for model in [settings.llm_model, settings.embed_model]:
        logger.info("Ensuring model is available", model=model)
        try:
            async with client.stream(
                "POST",
                "/api/pull",
                json={"name": model, "stream": True},
                timeout=httpx.Timeout(read=600.0, connect=30.0, write=30.0, pool=5.0),
            ) as resp:
                async for line in resp.aiter_lines():
                    if line:
                        data = json.loads(line)
                        status = data.get("status", "")
                        if status:
                            logger.debug("Model pull status", model=model, status=status)
        except Exception as e:
            logger.error("Failed to pull model", model=model, error=str(e))
