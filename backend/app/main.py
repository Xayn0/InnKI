"""Composition root: builds every dependency once and wires the HTTP app (Factory)."""

import asyncio
import logging
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import SecretStr

from app.agent.protocol import USER_API_KEY_HEADER, USER_BASE_URL_HEADER, USER_PROVIDER_HEADER
from app.agent.runner import AgentRunner, RunLimits
from app.agent.tools.registry import create_registries
from app.api.body_limit import BodyLimitMiddleware
from app.api.deps import Services
from app.api.error_handlers import register_error_handlers
from app.api.routes import account, agent, credentials, health, models, own_models
from app.api.run_upload import MAX_CONCURRENT_UPLOADS
from app.core.auth import TokenVerifier
from app.core.config import Settings
from app.core.logging import configure_logging
from app.core.rate_limit import RateLimiter
from app.credentials.cipher import KeyCipher
from app.credentials.store import CredentialStore
from app.credentials.vault import CredentialVault
from app.llm.accounts import CLOUDFLARE_URL, Account, AccountKey, ServerService
from app.llm.budget import DailyBudget
from app.llm.gateway import ModelGateway
from app.sandbox import Sandbox
from app.users.accounts import AccountService
from app.users.run_ledger import RunLedger
from app.users.server_access import ServerAccess

logger = logging.getLogger(__name__)


def create_app(settings: Settings | None = None, services: Services | None = None) -> FastAPI:
    """Tests pass `services` to replace the parts that reach the network."""
    settings = settings or Settings()
    configure_logging(settings.log_level)
    services = services or build_services(settings)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncGenerator[None, None]:
        await services.sandbox.start()
        yield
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
    app.add_middleware(
        BodyLimitMiddleware, max_bytes_by_path={"/api/agent/runs": settings.max_request_bytes}
    )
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
            USER_BASE_URL_HEADER,
        ],
        expose_headers=["Retry-After"],
    )
    for module in (health, models, own_models, agent, credentials, account):
        app.include_router(module.router, prefix="/api")
    return app


def build_services(settings: Settings) -> Services:
    supabase_http = httpx.AsyncClient(timeout=5.0)
    sandbox = Sandbox()
    server_access = _server_access(settings, supabase_http)
    return Services(
        settings=settings,
        gateway=ModelGateway(server_keys(settings), DailyBudget(settings.daily_budget_usd)),
        runner=AgentRunner(create_registries(sandbox), RunLimits(steps=settings.max_agent_steps)),
        sandbox=sandbox,
        guest_limiter=RateLimiter(
            burst=settings.guest_run_burst, per_hour=settings.guest_runs_per_hour
        ),
        user_limiter=RateLimiter(
            burst=settings.user_run_burst, per_hour=settings.user_runs_per_hour
        ),
        lookup_limiter=RateLimiter(burst=30, per_hour=120),
        supabase_http=supabase_http,
        upload_slots=asyncio.Semaphore(MAX_CONCURRENT_UPLOADS),
        verifier=(
            TokenVerifier(settings.supabase_url, supabase_http) if settings.supabase_url else None
        ),
        vault=_vault(settings, supabase_http),
        accounts=_accounts(settings, supabase_http, server_access),
        run_ledger=RunLedger(server_access),
    )


def server_keys(settings: Settings) -> dict[Account | ServerService, AccountKey]:
    """The accounts that this server pays for or has a free allowance at."""
    secrets: dict[Account | ServerService, SecretStr | None] = {
        "anthropic": settings.anthropic_api_key,
        "openrouter": settings.openrouter_api_key,
        "groq": settings.groq_api_key,
        "requesty": settings.requesty_api_key,
        "vercel": settings.vercel_ai_gateway_api_key,
        "zai": settings.zai_api_key,
        "google": settings.google_api_key,
        "nvidia": settings.nvidia_api_key,
    }
    keys = {a: AccountKey(secret.get_secret_value()) for a, secret in secrets.items() if secret}
    account_id, token = settings.cloudflare_account_id, settings.cloudflare_api_token
    if account_id and token:
        url = CLOUDFLARE_URL.format(account_id=account_id)
        keys["cloudflare"] = AccountKey(token.get_secret_value(), url)
    return keys


def _server_access(settings: Settings, http: httpx.AsyncClient) -> ServerAccess | None:
    if settings.supabase_url and settings.supabase_secret_key:
        return ServerAccess(settings.supabase_url, settings.supabase_secret_key, http)
    if settings.app_env == "production":
        logger.warning("SUPABASE_SECRET_KEY is not set: AI runs are neither recorded nor limited")
    return None


def _accounts(
    settings: Settings, http: httpx.AsyncClient, server_access: ServerAccess | None
) -> AccountService | None:
    url, anon_key = settings.supabase_url, settings.supabase_anon_key
    return AccountService(url, anon_key, http, server_access) if url and anon_key else None


def _vault(settings: Settings, http: httpx.AsyncClient) -> CredentialVault | None:
    url, anon_key = settings.supabase_url, settings.supabase_anon_key
    encryption_key = settings.credentials_encryption_key
    if not (url and anon_key and encryption_key):
        return None
    cipher = KeyCipher(encryption_key.get_secret_value())
    return CredentialVault(CredentialStore(url, anon_key, http), cipher)


app = create_app()
