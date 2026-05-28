"""
Application configuration loaded from environment variables.
"""
from functools import lru_cache
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # Application
    app_name: str = "Policy Assistant"
    company_name: str = "Your Company"
    debug: bool = False

    # Security
    secret_key: str
    token_expiry_hours: int = 8
    algorithm: str = "HS256"

    # Database
    database_url: str

    # Redis
    redis_url: str = "redis://redis:6379/0"

    # ChromaDB
    chroma_host: str = "chromadb"
    chroma_port: int = 8000

    # Ollama
    ollama_host: str = "http://ollama:11434"
    llm_model: str = "llama3.1:8b"
    embed_model: str = "nomic-embed-text"

    # LLM tuning
    llm_temperature: float = 0.1          # Low temp for factual answers
    llm_context_window: int = 8192
    llm_max_new_tokens: int = 1024
    rag_top_k: int = 8                    # Chunks retrieved per query
    rag_similarity_threshold: float = 0.35

    # Storage
    pdf_storage_path: str = "/app/pdfs"
    max_upload_size_mb: int = 50

    # First admin (created on startup)
    first_admin_email: str = "admin@company.com"
    first_admin_password: str = "ChangeMe123!"

    class Config:
        env_file = ".env"
        case_sensitive = False


@lru_cache()
def get_settings() -> Settings:
    return Settings()
