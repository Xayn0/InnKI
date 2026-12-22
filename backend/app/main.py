"""Composition root: builds every dependency once and wires the HTTP app (Factory)."""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import SecretStr

from app import sandbox
from app.agent.protocol import USER_API_KEY_HEADER, USER_PROVIDER_HEADER
from app.agent.runner import AgentRunner
from app.agent.tools.registry import create_registries
from app.api.body_limit import BodySizeLimitMiddleware
from app.api.deps import Services
from app.api.error_handlers import register_error_handlers
from app.api.routes import agent, credentials, health, models
from app.core.auth import TokenVerifier
from app.core.config import Settings
from app.core.logging import configure_logging
from app.core.rate_limit import RateLimiter
from app.credentials.cipher import KeyCipher
from app.credentials.store import CredentialStore
from app.credentials.vault import CredentialVault
from app.llm.catalog import Account
from app.llm.gateway import ModelGateway


def create_app(settings: Settings | None = None, services: Services | None = None) -> FastAPI:
    """Tests pass `services` to replace the parts that reach the network."""
    settings = settings or Settings()
    configure_logging(settings.log_level)
    services = services or build_services(settings)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncGenerator[None, None]:
        await sandbox.start_sandbox()
        yield
        await sandbox.stop_sandbox()
        await services.aclose()

    is_production = settings.app_env == "production"
    app = FastAPI(
        title="InnKI API",
        lifespan=lifespan,
        docs_url=None if is_production else "/docs",
        redoc_url=None,
        openapi_url=None if is_production else "/openapi.json",
    )
    app.state.services = services
    register_error_handlers(app)
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=settings.max_request_bytes)
    # Added last, so it is outermost and error responses carry CORS headers too.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=[
            "Authorization",
            "Content-Type",
            USER_PROVIDER_HEADER,
            USER_API_KEY_HEADER,
        ],
        expose_headers=["Retry-After"],
    )
    for module in (health, models, agent, credentials):
        app.include_router(module.router, prefix="/api")
    return app


def build_services(settings: Settings) -> Services:
    supabase_http = httpx.AsyncClient(timeout=5.0)
    return Services(
        settings=settings,
        gateway=ModelGateway(_server_keys(settings)),
        runner=AgentRunner(create_registries(sandbox), settings.max_agent_steps),
        guest_limiter=RateLimiter(
            burst=settings.guest_run_burst, per_hour=settings.guest_runs_per_hour
        ),
        user_limiter=RateLimiter(
            burst=settings.user_run_burst, per_hour=settings.user_runs_per_hour
        ),
        supabase_http=supabase_http,
        verifier=(
            TokenVerifier(settings.supabase_url, supabase_http) if settings.supabase_url else None
        ),
        vault=_vault(settings, supabase_http),
    )


def _server_keys(settings: Settings) -> dict[Account, str]:
    keys: dict[Account, SecretStr | None] = {
        "anthropic": settings.anthropic_api_key,
        "openrouter": settings.openrouter_api_key,
        "groq": settings.groq_api_key,
    }
    return {account: key.get_secret_value() for account, key in keys.items() if key}


def _vault(settings: Settings, http: httpx.AsyncClient) -> CredentialVault | None:
    url, anon_key = settings.supabase_url, settings.supabase_anon_key
    encryption_key = settings.credentials_encryption_key
    if not (url and anon_key and encryption_key):
        return None
    cipher = KeyCipher(encryption_key.get_secret_value())
    return CredentialVault(CredentialStore(url, anon_key, http), cipher)


app = create_app()
