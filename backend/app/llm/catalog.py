from collections.abc import Iterable
from dataclasses import dataclass
from typing import Literal

from app.llm.accounts import ALL_SERVICES, Account, ServerService
from app.llm.types import Effort, PromptForm

Endpoint = Account | ServerService | Literal["openrouter-claude"]
Tier = Literal["fast", "balanced", "deep"]
AUTO_MODEL_ID = "auto"
LONG_PROMPT_TOKENS = 100_000


@dataclass(frozen=True)
class RouteSpec:
    endpoint: Endpoint
    model: str
    effort: Effort | None = None
    max_tokens: int | None = 16_000
    prompt_form: PromptForm = "full"
    simpler_forms: tuple[PromptForm, ...] = ()

    @property
    def account(self) -> Account | ServerService:
        return "openrouter" if self.endpoint == "openrouter-claude" else self.endpoint


@dataclass(frozen=True)
class Price:
    input: float
    cache_write: float
    cache_read: float
    output: float
    long_prompt_factor: float = 1


@dataclass(frozen=True)
class CatalogModel:
    id: str
    label: str
    tier: Tier
    routes: tuple[RouteSpec, ...]
    price: Price | None = None
    allowance: str | None = None


def _claude(
    model_id: str,
    label: str,
    tier: Tier,
    slug: str,
    price: Price,
    effort: Effort = "medium",
    max_tokens: int = 16_000,
) -> CatalogModel:
    routes = (
        RouteSpec("anthropic", model_id, effort, max_tokens),
        RouteSpec("openrouter-claude", slug, effort, max_tokens),
    )
    return CatalogModel(id=model_id, label=label, tier=tier, routes=routes, price=price)


def _openrouter(
    model_id: str, label: str, tier: Tier, slug: str, price_in: float, price_out: float
) -> CatalogModel:
    price = Price(input=price_in, cache_write=price_in, cache_read=price_in, output=price_out)
    return CatalogModel(
        id=model_id,
        label=label,
        tier=tier,
        routes=(RouteSpec("openrouter", slug, max_tokens=16_000),),
        price=price,
    )


def _free(
    model_id: str, label: str, endpoint: Endpoint, model: str, allowance: str | None = None
) -> CatalogModel:
    return CatalogModel(
        id=f"free-{model_id}",
        label=label,
        tier="fast",
        routes=(RouteSpec(endpoint, model, max_tokens=8_000),),
        allowance=allowance,
    )


OPUS = _claude(
    "claude-opus-5-6",
    "Claude Opus 5.6",
    "balanced",
    "anthropic/claude-opus-5.6",
    Price(4, 5, 0.2, 20),
)
SONNET = _claude(
    "claude-sonnet-5-6",
    "Claude Sonnet 5.6",
    "balanced",
    "anthropic/claude-sonnet-5.6",
    Price(2, 2.5, 0.1, 10),
)
HAIKU = _claude(
    "claude-haiku-5-5",
    "Claude Haiku 5.5",
    "fast",
    "anthropic/claude-haiku-5.5",
    Price(0.1, 0.125, 0.01, 0.5, long_prompt_factor=5),
)
FABLE = _claude(
    "claude-fable-5-2",
    "Claude Fable 5.2",
    "deep",
    "anthropic/claude-fable-5.2",
    Price(8, 10, 0.2, 40),
    effort="high",
    max_tokens=32_000,
)

_OPENROUTER_SPECS: tuple[tuple[str, str, Tier, str, float, float], ...] = (
    ("or-gpt-5.6-sol", "GPT-5.6 Sol", "deep", "openai/gpt-5.6-sol", 5.50, 33.0),
    ("or-gpt-5.6-terra", "GPT-5.6 Terra", "balanced", "openai/gpt-5.6-terra", 2.00, 12.0),
    ("or-gpt-5.6-luna", "GPT-5.6 Luna", "fast", "openai/gpt-5.6-luna", 0.20, 1.20),
    ("or-gpt-5.4", "GPT-5.4", "balanced", "openai/gpt-5.4", 2.50, 15.0),
    ("or-gpt-5.4-mini", "GPT-5.4 mini", "fast", "openai/gpt-5.4-mini", 0.75, 4.50),
    ("or-gpt-5-mini", "GPT-5 mini", "fast", "openai/gpt-5-mini", 0.25, 2.00),
    ("or-gemini-4-carbon", "Gemini 4 Carbon", "deep", "google/gemini-4-carbon", 4.00, 20.0),
    ("or-gemini-4-neon", "Gemini 4 Neon", "balanced", "google/gemini-4-neon", 3.00, 15.0),
    (
        "or-gemini-4-hydrogen",
        "Gemini 4 Hydrogen",
        "balanced",
        "google/gemini-4-hydrogen",
        1.50,
        7.50,
    ),
    ("or-gemini-3.8-flash", "Gemini 3.8 Flash", "fast", "google/gemini-3.8-flash", 0.83, 4.12),
    ("or-qwen-4-max", "Qwen 4 Max", "balanced", "qwen/qwen4-max", 1.42, 4.27),
    ("or-qwen-4-35b", "Qwen 4 35B", "fast", "qwen/qwen4-35b-a3b", 0.02, 0.15),
    (
        "or-deepseek-v4.1-flash",
        "DeepSeek V4.1 Flash",
        "fast",
        "deepseek/deepseek-v4.1-flash",
        0.05,
        0.24,
    ),
    (
        "or-mistral-large-4",
        "Mistral Large 4",
        "balanced",
        "mistralai/mistral-large-4-0",
        0.70,
        2.10,
    ),
    ("or-mistral-5-flash", "Mistral 5 Flash", "fast", "mistralai/mistral-5-flash", 0.08, 0.24),
    ("or-grok-4.7", "Grok 4.7", "balanced", "x-ai/grok-4.7", 2.00, 6.00),
)

PAID_MODELS = (OPUS, SONNET, HAIKU, FABLE, *(_openrouter(*spec) for spec in _OPENROUTER_SPECS))

GOOGLE_FLASH_LITE_35 = _free(
    "google-gemini-3.5-flash-lite",
    "Gemini 3.5 Flash-Lite",
    "google",
    "gemini-3.5-flash-lite",
    "about 500 answers a day",
)
GOOGLE_FLASH_LITE_31 = _free(
    "google-gemini-3.1-flash-lite",
    "Gemini 3.1 Flash-Lite",
    "google",
    "gemini-3.1-flash-lite",
    "about 500 answers a day",
)
CLOUDFLARE_GEMMA = _free(
    "cloudflare-gemma-4-26b",
    "Gemma 4 26B",
    "cloudflare",
    "@cf/google/gemma-4-26b-a4b-it",
    "about 50 answers a day",
)
CLOUDFLARE_LLAMA = _free(
    "cloudflare-llama-4-scout",
    "Llama 4 Scout",
    "cloudflare",
    "@cf/meta/llama-4-scout-17b-16e-instruct",
    "about 20 answers a day",
)
CLOUDFLARE_QWEN = _free(
    "cloudflare-qwen-3.8-27b",
    "Qwen 3.8 27B",
    "cloudflare",
    "@cf/qwen/qwen3.8-27b",
    "about 10 answers a day",
)
REQUESTY_GEMMA = _free(
    "requesty-gemma-4-31b",
    "Gemma 4 31B",
    "requesty",
    "google/gemma-4-31b-it",
    "about 150 answers a day",
)
OPENROUTER_PARTICLE = _free(
    "openrouter-particle-1", "Particle 1", "openrouter", "particle-ai/particle-1:free", "often busy"
)
ZAI_GLM = _free(
    "zai-glm-4.6v-flash", "GLM 4.6V Flash", "zai", "glm-4.6v-flash", "one question at a time"
)

FREE_MODELS = (
    GOOGLE_FLASH_LITE_35,
    GOOGLE_FLASH_LITE_31,
    CLOUDFLARE_GEMMA,
    CLOUDFLARE_LLAMA,
    CLOUDFLARE_QWEN,
    REQUESTY_GEMMA,
    OPENROUTER_PARTICLE,
    ZAI_GLM,
)

FREE = CatalogModel(
    id="free",
    label="Free model",
    tier="fast",
    routes=tuple(route for model in FREE_MODELS for route in model.routes),
)

MODELS = (*PAID_MODELS, FREE, *FREE_MODELS)
AUTO = (FREE,)
AUTO_ON_SERVER_KEYS = (FREE,)


def model_for_route(spec: RouteSpec) -> CatalogModel | None:
    return next(
        (
            model
            for model in FREE_MODELS
            if any(
                (route.endpoint, route.model) == (spec.endpoint, spec.model)
                for route in model.routes
            )
        ),
        None,
    )


def service_for(
    model: CatalogModel, active_accounts: Iterable[Account | ServerService]
) -> str | None:
    if model.id == FREE.id:
        return None
    available = set(active_accounts)
    for route in model.routes:
        if route.account in available:
            return ALL_SERVICES[route.account].label
    if any(route.account == "openrouter" for route in model.routes):
        return ALL_SERVICES["openrouter"].label
    return ALL_SERVICES[model.routes[0].account].label


def models_for(model_id: str) -> tuple[CatalogModel, ...]:
    return AUTO if model_id == AUTO_MODEL_ID else tuple(m for m in MODELS if m.id == model_id)


def models_paid_by_server(model_id: str) -> tuple[CatalogModel, ...]:
    return AUTO_ON_SERVER_KEYS if model_id == AUTO_MODEL_ID else models_for(model_id)
