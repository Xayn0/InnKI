import asyncio
from collections.abc import Mapping

import anthropic
import httpx2
import openai

from app.core.errors import InvalidRequest, ModelNotSetUp
from app.llm.accounts import ALL_SERVICES, Account, AccountKey, ServerService
from app.llm.anthropic_provider import AnthropicProvider
from app.llm.base import LLMError, LLMProvider
from app.llm.breaker import CircuitBreaker
from app.llm.budget import DailyBudget, MeteredProvider
from app.llm.catalog import (
    CatalogModel,
    Endpoint,
    RouteSpec,
    models_for,
    models_paid_by_server,
    service_for,
)
from app.llm.chain import FallbackChain, Route
from app.llm.openai_provider import OpenAICompatibleProvider
from app.llm.own_models import chat_models, own_model
from app.llm.public_http import create_public_client, no_cookies
from app.llm.types import ModelName

TIMEOUT = anthropic.Timeout(connect=5.0, read=90.0, write=60.0, pool=5.0)
LIST_TIMEOUT_S = 15.0
OPENROUTER_CLAUDE_URL = "https://openrouter.ai/api"
CATALOG_ACCOUNTS: frozenset[Account] = frozenset({"anthropic", "openrouter"})
UserKeys = Mapping[Account, AccountKey]


class ModelGateway:
    def __init__(
        self,
        server_keys: Mapping[Account | ServerService, AccountKey],
        budget: DailyBudget,
        http_client: anthropic.DefaultAsyncHttpxClient | None = None,
        public_http_client: httpx2.AsyncClient | None = None,
    ) -> None:
        self._server_keys = server_keys
        self._budget = budget
        self._breaker = CircuitBreaker()
        self._http = http_client or anthropic.DefaultAsyncHttpxClient(
            timeout=TIMEOUT, cookies=no_cookies()
        )
        self._public_http = public_http_client or create_public_client(TIMEOUT)

    async def aclose(self) -> None:
        await self._http.aclose()
        await self._public_http.aclose()

    async def list_models(self, account: Account, key: AccountKey) -> list[ModelName]:
        try:
            async with asyncio.timeout(LIST_TIMEOUT_S):
                return chat_models(await self._adapter(account, key).list_models())
        except TimeoutError as error:
            raise LLMError("timed_out") from error

    def is_available(self, model: CatalogModel, user_keys: UserKeys) -> bool:
        return bool(self._catalog_routes((model,), model.id, user_keys))

    def service_for(self, model: CatalogModel, user_keys: UserKeys) -> str | None:
        active = {a for a in user_keys if a in CATALOG_ACCOUNTS} | set(self._server_keys)
        return service_for(model, active)

    def open_chain(self, model_id: str, user_keys: UserKeys) -> FallbackChain:
        if own := own_model(model_id):
            return FallbackChain(self._routes((own,), user_keys, uses_own_key=True))
        models = models_for(model_id)
        if not models:
            raise InvalidRequest(f"There is no model called '{model_id}'.")
        routes = self._catalog_routes(models, model_id, user_keys)
        if not routes and models[0].price is None:
            raise ModelNotSetUp(_describe_missing_key(models[0]))
        return FallbackChain(routes, self._breaker)

    def _catalog_routes(
        self, models: tuple[CatalogModel, ...], model_id: str, user_keys: UserKeys
    ) -> list[Route]:
        user_keys = {a: key for a, key in user_keys.items() if a in CATALOG_ACCOUNTS}
        paid_by_server = models_paid_by_server(model_id)
        if all(model.price is None for model in models):
            extra_user = {a: k for a, k in user_keys.items() if a not in self._server_keys}
            return [
                *self._routes(paid_by_server, self._server_keys, uses_own_key=False),
                *self._routes(models, extra_user, uses_own_key=True),
            ]
        return [
            *self._routes(models, user_keys, uses_own_key=True),
            *self._routes(paid_by_server, self._server_keys, uses_own_key=False),
        ]

    def _routes(
        self,
        models: tuple[CatalogModel, ...],
        keys: Mapping[Account | ServerService, AccountKey],
        *,
        uses_own_key: bool,
    ) -> list[Route]:
        return [
            Route(model, spec, self._provider(model, spec, key, uses_own_key), uses_own_key)
            for model in models
            for spec in model.routes
            if (key := keys.get(spec.account))
        ]

    def _provider(
        self, model: CatalogModel, spec: RouteSpec, key: AccountKey, uses_own_key: bool
    ) -> LLMProvider:
        provider = self._adapter(spec.endpoint, key)
        if uses_own_key or model.price is None:
            return provider
        return MeteredProvider(provider, model.price, self._budget)

    def _adapter(
        self, endpoint: Endpoint, key: AccountKey
    ) -> AnthropicProvider | OpenAICompatibleProvider:
        if endpoint == "openrouter-claude":
            return AnthropicProvider(
                anthropic.AsyncAnthropic(
                    auth_token=key.api_key,
                    base_url=OPENROUTER_CLAUDE_URL,
                    http_client=self._http,
                    max_retries=0,
                )
            )
        base_url = key.base_url or ALL_SERVICES[endpoint].base_url
        if endpoint == "anthropic":
            return AnthropicProvider(
                anthropic.AsyncAnthropic(
                    api_key=key.api_key, base_url=base_url, http_client=self._http, max_retries=0
                )
            )
        return OpenAICompatibleProvider(
            openai.AsyncOpenAI(
                api_key=key.api_key,
                base_url=base_url,
                http_client=self._public_http if endpoint == "custom" else self._http,
                max_retries=0,
            ),
            asks_for_usage=endpoint in ("openrouter", "groq"),
        )


def _describe_missing_key(model: CatalogModel) -> str:
    services = {ALL_SERVICES[route.account].label for route in model.routes}
    missing = f"has no key for {services.pop()}" if len(services) == 1 else "has no key for one"
    return f"{model.label} is not set up yet: InnKI {missing}. Choose another model for now."
