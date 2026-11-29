from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[4]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="TRACK_FLOW_", env_file=".env", extra="ignore")

    app_name: str = "track-flow"
    api_prefix: str = "/api/v1"
    database_url: str = f"sqlite:///{PROJECT_ROOT / 'data' / 'track_flow.db'}"
    upload_dir: Path = PROJECT_ROOT / "data" / "uploads"
    max_upload_size_bytes: int = 20 * 1024 * 1024  # 20MB
    max_import_uncompressed_bytes: int = 200 * 1024 * 1024  # 200MB
    max_import_entries: int = 10000
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    frontend_dist_dir: Path | None = None


@lru_cache
def get_settings() -> Settings:
    return Settings()
