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

from app.agent.runner import AgentRunner, RunLimits
from app.agent.tools.registry import create_registries
from app.core.auth import TokenVerifier
from app.core.config import Settings
from app.credentials.cipher import KeyCipher
from app.credentials.store import CredentialStore
from app.credentials.vault import CredentialVault
from app.llm.accounts import Account, AccountKey
from app.llm.base import LLMError
from app.llm.catalog import CatalogModel
from app.llm.chain import FallbackChain
from app.llm.types import ModelName
from app.main import build_services, create_app
from tests.fakes import FakeMathEngine, ScriptedProvider, chain_of, turn

SUPABASE_URL = "https://project.supabase.test"


@dataclass
class FakeSupabase:
    """Serves the signing keys and a `provider_credentials` table with row-level security."""

    signing_key: ec.EllipticCurvePrivateKey = field(
        default_factory=lambda: ec.generate_private_key(ec.SECP256R1())
    )
    # Ciphertext and base URL by user and provider.
    rows: dict[tuple[str, str], tuple[str, str | None]] = field(default_factory=dict)
    is_down: bool = False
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
        return self._handle_table(request)

    def _handle_table(self, request: httpx.Request) -> httpx.Response:
        assert request.headers["apikey"] == "anon-key"
        token = request.headers["Authorization"].removeprefix("Bearer ")
        owner = jwt.decode(token, options={"verify_signature": False})["sub"]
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

    def is_available(
        self, model: CatalogModel, user_keys: dict[Account, AccountKey], *, is_guest: bool
    ) -> bool:
        return model.id == "free" or bool(user_keys)

    def open_chain(
        self, model_id: str, user_keys: dict[Account, AccountKey], *, is_guest: bool
    ) -> FallbackChain:
        self.opened.append((model_id, dict(user_keys)))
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

    def make(**overrides: object) -> FastAPI:
        settings = Settings(
            _env_file=None, app_env="test", allowed_origins="https://app.test", **overrides
        )
        supabase_http = httpx.AsyncClient(transport=httpx.MockTransport(supabase.handle))
        store = CredentialStore(SUPABASE_URL, "anon-key", supabase_http)
        services = replace(
            build_services(settings),
            gateway=gateway,
            runner=AgentRunner(create_registries(FakeMathEngine()), RunLimits()),
            verifier=TokenVerifier(SUPABASE_URL, supabase_http),
            vault=CredentialVault(store, KeyCipher(Fernet.generate_key().decode())),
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
