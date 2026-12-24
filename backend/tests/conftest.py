"""A running API whose neighbors (Supabase, AI providers, math engine) are fakes."""

import json
import time
from collections.abc import AsyncGenerator, Callable
from dataclasses import dataclass, field, replace

import httpx
import jwt
import pytest
from cryptography.fernet import Fernet
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import FastAPI
from pydantic import SecretStr

from app.agent.runner import AgentRunner, RunLimits
from app.agent.tools.registry import create_registries
from app.core.auth import TokenVerifier
from app.core.config import Settings
from app.core.errors import AppError
from app.credentials.cipher import KeyCipher
from app.credentials.store import CredentialStore
from app.credentials.vault import CredentialVault
from app.llm.accounts import Account, AccountKey
from app.llm.base import LLMError
from app.llm.catalog import CatalogModel
from app.llm.chain import FallbackChain
from app.llm.types import ModelName
from app.main import build_services, create_app
from app.users.accounts import AccountService
from app.users.run_ledger import RunLedger
from app.users.server_access import ServerAccess
from tests.fakes import FakeMathEngine, ScriptedProvider, chain_of, turn

SUPABASE_URL = "https://project.supabase.test"
SERVER_KEY = "server-key"


@dataclass
class FakeSupabase:
    """Serves the signing keys, a `provider_credentials` table with row-level security, and what the
    server's own key can reach: AI runs, files and users.
    """

    signing_key: ec.EllipticCurvePrivateKey = field(
        default_factory=lambda: ec.generate_private_key(ec.SECP256R1())
    )
    # Ciphertext and base URL by user and provider.
    rows: dict[tuple[str, str], tuple[str, str | None]] = field(default_factory=dict)
    is_down: bool = False
    # Rows of `ai_runs` by id, and how many of them a month allows.
    runs: dict[str, dict] = field(default_factory=dict)
    run_limit: int | None = 100
    # Email address by user id, and the paths of all files.
    users: dict[str, str] = field(default_factory=lambda: {"user-1": "User-1@example.com"})
    files: list[str] = field(default_factory=list)
    deleted_users: set[str] = field(default_factory=set)
    requests: list[httpx.Request] = field(default_factory=list)

    def token(self, user_id: str = "user-1", **claims: object) -> str:
        payload = {
            "sub": user_id,
            "aud": "authenticated",
            "iss": f"{SUPABASE_URL}/auth/v1",
            "exp": time.time() + 60,
            **claims,
        }
        return jwt.encode(payload, self.signing_key, "ES256", headers={"kid": "key-1"})

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.is_down:
            return httpx.Response(503)
        if request.url.path.endswith("/jwks.json"):
            public = json.loads(jwt.algorithms.ECAlgorithm.to_jwk(self.signing_key.public_key()))
            return httpx.Response(200, json={"keys": [{**public, "kid": "key-1", "alg": "ES256"}]})
        if request.headers["apikey"] == SERVER_KEY:
            assert request.headers["Authorization"] == f"Bearer {SERVER_KEY}"
            return self._handle_server(request)
        if request.url.path.endswith("/rpc/account_usage"):
            return httpx.Response(200, json=[self._usage(self._caller(request))])
        if request.url.path == "/auth/v1/user":
            email = self.users.get(self._caller(request))
            return httpx.Response(200, json={"email": email}) if email else httpx.Response(403)
        return self._handle_table(request)

    def _handle_server(self, request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content) if request.content else {}
        match request.method, request.url.path:
            case "POST", "/rest/v1/rpc/reserve_ai_run":
                return self._reserve(body["run_id"], body["account_id"])
            case "POST", "/rest/v1/ai_runs":
                self.runs[body["id"]] = body
                return httpx.Response(201)
            case "POST", "/storage/v1/object/list-v2/assets":
                found = [path for path in self.files if path.startswith(body["prefix"])]
                objects = [{"name": path} for path in found[: body["limit"]]]
                return httpx.Response(200, json={"objects": objects})
            case "DELETE", "/storage/v1/object/assets":
                self.files = [path for path in self.files if path not in body["prefixes"]]
                return httpx.Response(200, json=[])
            case "DELETE", path if path.startswith("/auth/v1/admin/users/"):
                self.deleted_users.add(path.rpartition("/")[2])
                return httpx.Response(200, json={})
        raise AssertionError(f"unexpected use of the server key: {request.method} {request.url}")

    def _reserve(self, run_id: str, user_id: str) -> httpx.Response:
        if user_id in self.deleted_users:
            return httpx.Response(409, json={"code": "23503"})
        is_allowed = self.run_limit is None or self._runs_used(user_id) < self.run_limit
        if is_allowed:
            self.runs[run_id] = {
                "user_id": user_id,
                "status": "running",
                "counts_toward_plan": True,
            }
        row = {
            "is_allowed": is_allowed,
            "run_limit": self.run_limit,
            "plan_name": "Free",
            "renews_at": "2027-01-01T00:00:00+00:00",
        }
        return httpx.Response(200, json=[row])

    def _runs_used(self, user_id: str) -> int:
        return sum(
            run["user_id"] == user_id and run["counts_toward_plan"] for run in self.runs.values()
        )

    def _usage(self, user_id: str) -> dict[str, object]:
        return {
            "plan_id": "free",
            "plan_name": "Free",
            "period_start": "2026-12-01T00:00:00+00:00",
            "period_end": "2027-01-01T00:00:00+00:00",
            "ai_runs_used": self._runs_used(user_id),
            "ai_runs_limit": self.run_limit,
            "storage_used_bytes": 0,
            "storage_limit_bytes": 104857600,
        }

    def _caller(self, request: httpx.Request) -> str:
        assert request.headers["apikey"] == "anon-key"
        token = request.headers["Authorization"].removeprefix("Bearer ")
        return jwt.decode(token, options={"verify_signature": False})["sub"]

    def _handle_table(self, request: httpx.Request) -> httpx.Response:
        owner = self._caller(request)
        if request.method == "POST":
            body = json.loads(request.content)
            self.rows[owner, body["provider"]] = (body["ciphertext"], body["base_url"])
            return httpx.Response(201, json=[self._row(owner, body["provider"])])
        if request.method == "DELETE":
            provider = request.url.params["provider"].removeprefix("eq.")
            self.rows.pop((owner, provider), None)
            return httpx.Response(204)
        own = [self._row(owner, provider) for user, provider in self.rows if user == owner]
        return httpx.Response(200, json=own)

    def _row(self, owner: str, provider: str) -> dict[str, str | None]:
        ciphertext, base_url = self.rows[owner, provider]
        return {
            "provider": provider,
            "ciphertext": ciphertext,
            "base_url": base_url,
            "updated_at": "2026-12-22T10:00:00+00:00",
        }


class FakeGateway:
    """Hands out scripted providers and records what was asked for."""

    def __init__(self) -> None:
        self.provider = ScriptedProvider(*[turn("Hello") for _ in range(50)])
        self.opened: list[tuple[str, dict[Account, AccountKey]]] = []
        self.listed: list[tuple[Account, AccountKey]] = []
        self.list_error: LLMError | None = None
        self.open_error: AppError | None = None

    def is_available(self, model: CatalogModel, user_keys: dict[Account, AccountKey]) -> bool:
        return model.id == "free" or bool(user_keys)

    def open_chain(self, model_id: str, user_keys: dict[Account, AccountKey]) -> FallbackChain:
        self.opened.append((model_id, dict(user_keys)))
        if self.open_error:
            raise self.open_error
        return chain_of(self.provider)

    async def list_models(self, account: Account, key: AccountKey) -> list[ModelName]:
        self.listed.append((account, key))
        if self.list_error:
            raise self.list_error
        return [ModelName("llama-4", "Llama 4")]

    async def aclose(self) -> None:
        pass


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep the retries of busy models, without the pauses between them."""
    monkeypatch.setattr(FallbackChain, "RETRY_DELAYS_S", (0.0, 0.0))


@pytest.fixture
def supabase() -> FakeSupabase:
    return FakeSupabase()


@pytest.fixture
def gateway() -> FakeGateway:
    return FakeGateway()


AppFactory = Callable[..., FastAPI]
ClientFactory = Callable[..., httpx.AsyncClient]


@pytest.fixture
def make_app(supabase: FakeSupabase, gateway: FakeGateway) -> AppFactory:
    """Build the app with the given settings."""

    def make(*, has_server_key: bool = True, **overrides: object) -> FastAPI:
        settings = Settings(
            _env_file=None, app_env="test", allowed_origins="https://app.test", **overrides
        )
        supabase_http = httpx.AsyncClient(transport=httpx.MockTransport(supabase.handle))
        store = CredentialStore(SUPABASE_URL, "anon-key", supabase_http)
        server = (
            ServerAccess(SUPABASE_URL, SecretStr(SERVER_KEY), supabase_http)
            if has_server_key
            else None
        )
        services = replace(
            build_services(settings),
            gateway=gateway,
            runner=AgentRunner(create_registries(FakeMathEngine()), RunLimits()),
            verifier=TokenVerifier(SUPABASE_URL, supabase_http),
            vault=CredentialVault(store, KeyCipher(Fernet.generate_key().decode())),
            accounts=AccountService(SUPABASE_URL, "anon-key", supabase_http, server),
            run_ledger=RunLedger(server),
        )
        return create_app(settings, services)

    return make


@pytest.fixture
async def make_client(make_app: AppFactory) -> AsyncGenerator[ClientFactory, None]:
    """Build a client for an app with the given settings."""
    clients: list[httpx.AsyncClient] = []

    def make(**overrides: object) -> httpx.AsyncClient:
        transport = httpx.ASGITransport(make_app(**overrides), raise_app_exceptions=False)
        clients.append(httpx.AsyncClient(transport=transport, base_url="https://api.test"))
        return clients[-1]

    yield make
    for client in clients:
        await client.aclose()


@pytest.fixture
def client(make_client: ClientFactory) -> httpx.AsyncClient:
    return make_client()
