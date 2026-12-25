"""Typed settings, read from the environment (and ``backend/.env`` during development).

This is the only module that reads environment variables. Secrets are ``SecretStr`` so they
never show up in a repr, a log line or a traceback.
"""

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

    # Supabase: verifies sign-ins and stores encrypted user keys. Optional; guests work without it.
    supabase_url: str | None = None
    supabase_anon_key: str | None = None
    # Bypasses row-level security. Only app/users/ uses it: to count AI runs and to delete accounts.
    # Without it, runs are neither recorded nor limited by plan.
    supabase_secret_key: SecretStr | None = None
    credentials_encryption_key: SecretStr | None = None

    # AI accounts paid for by this server. Any subset; the fallback chain skips missing ones.
    anthropic_api_key: SecretStr | None = None
    openrouter_api_key: SecretStr | None = None
    groq_api_key: SecretStr | None = None
    # Free services. Cloudflare needs both of its values.
    cloudflare_account_id: str | None = None
    cloudflare_api_token: SecretStr | None = None
    requesty_api_key: SecretStr | None = None
    vercel_ai_gateway_api_key: SecretStr | None = None
    zai_api_key: SecretStr | None = None
    # Prototyping free tier (trains on prompts; unset or switch to paid before public EEA launch).
    google_api_key: SecretStr | None = None
    # Prototyping free tier (up to 40 requests/min).
    nvidia_api_key: SecretStr | None = None
    # What all callers together may spend on those accounts per day (UTC), at catalog prices. After
    # that, `auto` uses free models only. Counted in memory: a restart or deployment resets it, so
    # also set a spending limit at the provider.
    daily_budget_usd: float = Field(default=1.0, ge=0)

    # Name of a header that carries the real client address. Set it only when a proxy you control
    # overwrites that header on every request (Railway's edge does so for X-Real-IP). Otherwise a
    # guest could forge it and dodge the rate limit.
    client_ip_header: str | None = None

    # Token bucket per caller: `burst` runs at once, refilled at `per_hour`.
    guest_run_burst: int = Field(default=10, gt=0)
    guest_runs_per_hour: float = Field(default=60, gt=0)
    user_run_burst: int = Field(default=20, gt=0)
    user_runs_per_hour: float = Field(default=240, gt=0)

    # Size of a run request, most of which is the snapshot.
    max_request_bytes: int = Field(default=12_000_000, gt=0)
    max_agent_steps: int = Field(default=8, gt=0)

    @field_validator("allowed_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        """Accept a comma-separated list. Origins never end in a slash, but people type one."""
        if isinstance(value, str):
            return [origin.strip().rstrip("/") for origin in value.split(",") if origin.strip()]
        return value

    @field_validator("supabase_url")
    @classmethod
    def _strip_trailing_slash(cls, value: str | None) -> str | None:
        return value.rstrip("/") if value else None
