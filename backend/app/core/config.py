from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_ignore_empty=True,
        extra="ignore",
    )

    app_env: Literal["development", "test", "production"] = "development"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    allowed_origins: Annotated[list[str], NoDecode] = ["http://localhost:5173"]

    supabase_url: str | None = None
    supabase_anon_key: str | None = None
    supabase_secret_key: SecretStr | None = None
    credentials_encryption_key: SecretStr | None = None

    anthropic_api_key: SecretStr | None = None
    openrouter_api_key: SecretStr | None = None
    groq_api_key: SecretStr | None = None
    cloudflare_account_id: str | None = None
    cloudflare_api_token: SecretStr | None = None
    requesty_api_key: SecretStr | None = None
    zai_api_key: SecretStr | None = None
    google_api_key: SecretStr | None = None
    nvidia_api_key: SecretStr | None = None
    daily_budget_usd: float = Field(default=1.0, ge=0)

    client_ip_header: str | None = None

    guest_run_burst: int = Field(default=10, gt=0)
    guest_runs_per_hour: float = Field(default=60, gt=0)
    user_run_burst: int = Field(default=20, gt=0)
    user_runs_per_hour: float = Field(default=240, gt=0)

    max_request_bytes: int = Field(default=12_000_000, gt=0)
    max_agent_steps: int = Field(default=8, gt=0)

    @field_validator("allowed_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [origin.strip().rstrip("/") for origin in value.split(",") if origin.strip()]
        return value

    @field_validator("supabase_url")
    @classmethod
    def _strip_trailing_slash(cls, value: str | None) -> str | None:
        return value.rstrip("/") if value else None
