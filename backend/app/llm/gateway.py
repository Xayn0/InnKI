"""Decides which routes a caller may use and builds their providers (Factory)."""

from collections.abc import Mapping

import anthropic
import openai

from app.core.errors import InvalidRequest
from app.llm.anthropic_provider import AnthropicProvider
from app.llm.base import LLMProvider
from app.llm.budget import DailyBudget, MeteredProvider
from app.llm.catalog import (
    ACCOUNT_FOR_ENDPOINT,
    Account,
    CatalogModel,
    Endpoint,
    RouteSpec,
    models_for,
    models_paid_by_server,
)
from app.llm.chain import FallbackChain, Route
from app.llm.openai_provider import OpenAICompatibleProvider

# `read` is the longest silence allowed inside a stream, not the length of the whole answer.
TIMEOUT = anthropic.Timeout(connect=5.0, read=90.0, write=60.0, pool=5.0)

BASE_URLS: dict[Endpoint, str] = {
    "anthropic": "https://api.anthropic.com",
    "openrouter-claude": "https://openrouter.ai/api",
    "openrouter": "https://openrouter.ai/api/v1",
    "groq": "https://api.groq.com/openai/v1",
}


class ModelGateway:
    def __init__(
        self,
        server_keys: Mapping[Account, str],
        budget: DailyBudget,
        http_client: anthropic.DefaultAsyncHttpxClient | None = None,
    ) -> None:
        self._server_keys = dict(server_keys)
        self._budget = budget
        # Shared by every client below, so runs reuse connections whichever key they use.
        self._http = http_client or anthropic.DefaultAsyncHttpxClient(timeout=TIMEOUT)

    async def aclose(self) -> None:
        await self._http.aclose()

    def is_available(
        self, model: CatalogModel, user_keys: Mapping[Account, str], *, is_guest: bool
    ) -> bool:
        """Whether this caller can choose the model."""
        return bool(self.open_chain(model.id, user_keys, is_guest=is_guest).routes)

    def open_chain(
        self, model_id: str, user_keys: Mapping[Account, str], *, is_guest: bool
    ) -> FallbackChain:
        """Routes on the user's own keys come first, then the server's. Both keep catalog order.

        The chain is empty when the model needs a key of the user's own and there is none.
        """
        models = models_for(model_id)
        if not models:
            raise InvalidRequest(f"There is no model called '{model_id}'.")
        paid_by_server = models_paid_by_server(model_id, is_guest=is_guest)
        return FallbackChain(
            [
                *self._routes(models, user_keys, uses_own_key=True),
                *self._routes(paid_by_server, self._server_keys, uses_own_key=False),
            ]
        )

    def _routes(
        self,
        models: tuple[CatalogModel, ...],
        keys: Mapping[Account, str],
        *,
        uses_own_key: bool,
    ) -> list[Route]:
        return [
            Route(model, spec, self._provider(model, spec, key, uses_own_key), uses_own_key)
            for model in models
            for spec in model.routes
            if (key := keys.get(ACCOUNT_FOR_ENDPOINT[spec.endpoint]))
        ]

    def _provider(
        self, model: CatalogModel, spec: RouteSpec, key: str, uses_own_key: bool
    ) -> LLMProvider:
        provider = self._adapter(spec.endpoint, key)
        if uses_own_key or model.price is None:
            return provider
        return MeteredProvider(provider, model.price, self._budget)

    def _adapter(self, endpoint: Endpoint, key: str) -> LLMProvider:
        # No SDK retries: the chain decides whether to retry or move on. Credentials and URLs are
        # always explicit, because the SDKs otherwise fall back to environment variables.
        base_url = BASE_URLS[endpoint]
        match endpoint:
            case "anthropic":
                claude = anthropic.AsyncAnthropic(
                    api_key=key, base_url=base_url, http_client=self._http, max_retries=0
                )
                return AnthropicProvider(claude)
            case "openrouter-claude":
                claude = anthropic.AsyncAnthropic(
                    auth_token=key, base_url=base_url, http_client=self._http, max_retries=0
                )
                return AnthropicProvider(claude)
            case "openrouter" | "groq":
                return OpenAICompatibleProvider(
                    openai.AsyncOpenAI(
                        api_key=key, base_url=base_url, http_client=self._http, max_retries=0
                    )
                )
