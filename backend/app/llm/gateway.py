"""Decides which routes a caller may use and builds their providers (Factory).

The server's keys pay for models of the catalog only. A model of the user's own account
(own_models.py) runs on their key or not at all.
"""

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
)
from app.llm.chain import FallbackChain, Route
from app.llm.openai_provider import OpenAICompatibleProvider
from app.llm.own_models import chat_models, own_model
from app.llm.public_http import create_public_client, no_cookies
from app.llm.types import ModelName

# `read` is the longest silence allowed inside a stream, not the length of the whole answer.
TIMEOUT = anthropic.Timeout(connect=5.0, read=90.0, write=60.0, pool=5.0)
LIST_TIMEOUT_S = 15.0

OPENROUTER_CLAUDE_URL = "https://openrouter.ai/api"

# The accounts whose keys serve the catalog. A user's Groq key does not: they would get the short
# prompt of the free model there, before better ones.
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
        # Shared by all runs, so that one does not wait for what just failed another.
        self._breaker = CircuitBreaker()
        # Shared by every client below, so runs reuse connections whichever key they use.
        self._http = http_client or anthropic.DefaultAsyncHttpxClient(
            timeout=TIMEOUT, cookies=no_cookies()
        )
        # For the addresses that users name.
        self._public_http = public_http_client or create_public_client(TIMEOUT)

    async def aclose(self) -> None:
        await self._http.aclose()
        await self._public_http.aclose()

    async def list_models(self, account: Account, key: AccountKey) -> list[ModelName]:
        """The models of a user's own account. Raises LLMError when it cannot be asked."""
        try:
            async with asyncio.timeout(LIST_TIMEOUT_S):
                return chat_models(await self._adapter(account, key).list_models())
        except TimeoutError as error:
            raise LLMError("timed_out") from error

    def is_available(self, model: CatalogModel, user_keys: UserKeys) -> bool:
        """Whether the model can answer this caller."""
        return bool(self._catalog_routes((model,), model.id, user_keys))

    def open_chain(self, model_id: str, user_keys: UserKeys) -> FallbackChain:
        """Routes on the user's own keys come first, then the server's. Both keep catalog order.

        The chain is empty when the model needs a key of the user's own and there is none. Raises
        ModelNotSetUp when it needs one of this server's that is missing.
        """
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
        # No SDK retries: the chain decides whether to retry or move on. Credentials and URLs are
        # always explicit, because the SDKs otherwise fall back to environment variables.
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
                # Only an address that a user named needs the guarded client.
                http_client=self._public_http if endpoint == "custom" else self._http,
                max_retries=0,
            ),
            asks_for_usage=endpoint in ("openrouter", "groq"),
        )


def _describe_missing_key(model: CatalogModel) -> str:
    """Of a free model. Its key is one of this server's."""
    services = {ALL_SERVICES[route.account].label for route in model.routes}
    missing = f"has no key for {services.pop()}" if len(services) == 1 else "has no key for one"
    return f"{model.label} is not set up yet: InnKI {missing}. Choose another model for now."
