"""The models InnKI offers, and the routes that can serve each one, best first.

Pure data: change models here and nowhere else. Names and prices were checked on 2026-12-23 against
https://platform.claude.com/docs/en/models/overview,
https://platform.claude.com/docs/en/about-claude/pricing, https://openrouter.ai/api/v1/models
(which charges the same) and Groq's /models; the other free ones on 2026-12-24 against
https://developers.cloudflare.com/workers-ai/platform/pricing/, https://ai-gateway.vercel.sh/v1/models,
https://docs.requesty.ai/features/free-models and https://docs.z.ai/guides/vlm/glm-4.6v.
"""

from dataclasses import dataclass, replace
from typing import Literal

from app.llm.accounts import Account, ServerService
from app.llm.types import Effort, PromptForm

# Where a request goes. OpenRouter has two endpoints: Claude uses the Anthropic-compatible one,
# because only that one carries thinking blocks through a tool loop unchanged.
Endpoint = Account | ServerService | Literal["openrouter-claude"]

Tier = Literal["fast", "balanced", "deep"]

AUTO_MODEL_ID = "auto"


@dataclass(frozen=True)
class RouteSpec:
    endpoint: Endpoint
    model: str
    effort: Effort | None = None
    # Includes thinking. Generous, because running out means the answer is lost. None leaves it to
    # the service.
    max_tokens: int | None = 16_000
    prompt_form: PromptForm = "full"
    # What to try, in this order, when the service refuses `prompt_form`.
    simpler_forms: tuple[PromptForm, ...] = ()

    @property
    def account(self) -> Account | ServerService:
        """Who gets billed."""
        return "openrouter" if self.endpoint == "openrouter-claude" else self.endpoint


# Some models cost more per token once the prompt is longer than this.
LONG_PROMPT_TOKENS = 100_000


@dataclass(frozen=True)
class Price:
    """US dollars per million tokens."""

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
    # None for models that cost nothing.
    price: Price | None = None
    # How far a free model goes, in words for the user.
    allowance: str | None = None


def _claude(
    model_id: str,
    label: str,
    tier: Tier,
    openrouter_slug: str,
    price: Price,
    effort: Effort,
    max_tokens: int,
) -> CatalogModel:
    return CatalogModel(
        id=model_id,
        label=label,
        tier=tier,
        routes=(
            RouteSpec("anthropic", model_id, effort, max_tokens),
            RouteSpec("openrouter-claude", openrouter_slug, effort, max_tokens),
        ),
        price=price,
    )


OPUS = _claude(
    "claude-opus-5-6",
    "Claude Opus 5.6",
    "balanced",
    "anthropic/claude-opus-5.6",
    Price(input=4, cache_write=5, cache_read=0.2, output=20),
    effort="medium",
    max_tokens=16_000,
)
SONNET = _claude(
    "claude-sonnet-5-6",
    "Claude Sonnet 5.6",
    "balanced",
    "anthropic/claude-sonnet-5.6",
    Price(input=2, cache_write=2.5, cache_read=0.1, output=10),
    effort="medium",
    max_tokens=16_000,
)
HAIKU = _claude(
    "claude-haiku-5-5",
    "Claude Haiku 5.5",
    "fast",
    "anthropic/claude-haiku-5.5",
    Price(input=0.1, cache_write=0.125, cache_read=0.01, output=0.5, long_prompt_factor=5),
    effort="medium",
    max_tokens=16_000,
)
FABLE = _claude(
    "claude-fable-5-2",
    "Claude Fable 5.2",
    "deep",
    "anthropic/claude-fable-5.2",
    Price(input=8, cache_write=10, cache_read=0.2, output=40),
    effort="high",
    max_tokens=32_000,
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


# The notes at the free models are measurements of 2026-12-24, each request with two pictures and a
# tool. Where there are none, there was no key yet. The allowances are for all users together. They
# are worked out from the limits of the service, with 14,000 input and 1,000 output tokens per call.
#
# Not offered:
# - models without vision or tools
# - openrouter/free, which picks a model at random
# - nvidia/nemotron-3-nano-omni, which sent nothing in 60 seconds
# - OVHcloud, which accepts no more than 1,000 characters without a paid account
# - services whose free plan forbids anything but trying the models out (NVIDIA, SambaNova, Cohere,
#   Cerebras)
#
# Google AI Studio's free tier is included for prototyping; it trains on prompts and requires paid
# billing before opening to public users in the EEA/Switzerland/UK.

# High-quota Google AI Studio free-tier models (probed 2026-12-26). Each has its own daily bucket:
# Flash-Lite ~500 RPD / 15 RPM, Gemma 4 26B ~1,500 RPD / 30 RPM (regular Flash is ~20 RPD).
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
GOOGLE_GEMMA_26B = _free(
    "google-gemma-4-26b",
    "Gemma 4 26B",
    "google",
    "gemma-4-26b-a4b-it",
    "about 1,500 answers a day",
)

# 10,000 neurons a day for all models at Cloudflare. Nothing sent there is kept or trained on.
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
# 200 calls a day. Keeps what is sent for 30 days, and does not train on it.
REQUESTY_GEMMA = _free(
    "requesty-gemma-4-31b",
    "Gemma 4 31B",
    "requesty",
    "google/gemma-4-31b-it",
    "about 150 answers a day",
)
# 5 dollars a month for all models at Vercel, until its owner buys credit. No provider of these
# trains on what is sent.
VERCEL_QWEN = _free(
    "vercel-qwen-3.7-flash",
    "Qwen 3.7 Flash",
    "vercel",
    "alibaba/qwen3.7-flash",
    "about 200 answers a day",
)
VERCEL_MISTRAL = _free(
    "vercel-mistral-5-nano",
    "Mistral 5 Nano",
    "vercel",
    "mistral/mistral-5-nano",
    "about 75 answers a day",
)
VERCEL_MUSE = _free(
    "vercel-muse-ember",
    "Muse Ember",
    "vercel",
    "meta/muse-ember",
    "about 60 answers a day",
)
VERCEL_GPT = _free(
    "vercel-gpt-5-mini",
    "GPT-5 mini",
    "vercel",
    "openai/gpt-5-mini",
    "about 20 answers a day",
)
# 50 calls a day for all free models at OpenRouter, failed ones included. Only Particle 1 answers
# reliably; the Gemma and Nemotron :free routes returned 429/503 on every check and were dropped.
OPENROUTER_PARTICLE = _free(
    "openrouter-particle-1",
    "Particle 1",
    "openrouter",
    "particle-ai/particle-1:free",
    "often busy",
)
ZAI_GLM = _free(
    "zai-glm-4.6v-flash", "GLM 4.6V Flash", "zai", "glm-4.6v-flash", "one question at a time"
)
# Right in 2 seconds. The free tier allows this whole server 100 calls a day and about one per
# minute, with 7000 input tokens, of which each image takes 2048, and 1000 output tokens. A request
# for more is refused outright.
GROQ_QWEN = CatalogModel(
    id="free-groq-qwen-3.8-27b",
    label="Qwen 3.8 27B",
    tier="fast",
    routes=(
        RouteSpec("groq", "qwen/qwen3.8-27b", effort="low", max_tokens=1_000, prompt_form="short"),
    ),
    allowance="about 30 answers a day",
)
# Prototyping free quota (up to 40 requests/min; vision screening can return 503 intermittently).
NVIDIA_QWEN = _free(
    "nvidia-qwen-4-35b",
    "Qwen 4 35B",
    "nvidia",
    "qwen/qwen4-35b-a3b",
    "up to 40/min, prototyping",
)
NVIDIA_NEMOTRON = _free(
    "nvidia-nemotron-3.5-vl",
    "Nemotron 3.5 Super VL",
    "nvidia",
    "nvidia/nemotron-3.5-super-vl-120b-a12b",
    "up to 40/min, prototyping",
)

# Each can be chosen by name. In the order of the list that users see.
FREE_MODELS = (
    GOOGLE_FLASH_LITE_35,
    GOOGLE_FLASH_LITE_31,
    GOOGLE_GEMMA_26B,
    CLOUDFLARE_GEMMA,
    CLOUDFLARE_LLAMA,
    CLOUDFLARE_QWEN,
    REQUESTY_GEMMA,
    VERCEL_QWEN,
    VERCEL_MISTRAL,
    VERCEL_MUSE,
    VERCEL_GPT,
    OPENROUTER_PARTICLE,
    GROQ_QWEN,
    ZAI_GLM,
    NVIDIA_QWEN,
    NVIDIA_NEMOTRON,
)

FREE = CatalogModel(
    id="free",
    label="Free model",
    tier="fast",
    # In the order they are asked: Google AI Studio's three independent high-quota free buckets
    # first (for prototyping), then those whose allowance belongs to this server alone, by how far
    # it goes and what happens to the data. Groq runs before Z.ai and NVIDIA because it answers
    # reliably in under a second (with the short prompt). NVIDIA sits at the end for when its
    # vision screening endpoint is healthy.
    routes=tuple(
        route
        for model in (
            GOOGLE_FLASH_LITE_35,
            GOOGLE_FLASH_LITE_31,
            GOOGLE_GEMMA_26B,
            CLOUDFLARE_GEMMA,
            REQUESTY_GEMMA,
            VERCEL_QWEN,
            OPENROUTER_PARTICLE,
            GROQ_QWEN,
            ZAI_GLM,
            NVIDIA_QWEN,
            NVIDIA_NEMOTRON,
        )
        for route in model.routes
    ),
)

MODELS = (OPUS, SONNET, HAIKU, FABLE, FREE, *FREE_MODELS)


def model_for_route(spec: RouteSpec) -> CatalogModel | None:
    """The concrete free model behind `spec`, when `FREE` picked one of its routes."""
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


def _at_low_effort(model: CatalogModel) -> CatalogModel:
    return replace(model, routes=tuple(replace(route, effort="low") for route in model.routes))


# What `auto` tries, in order, on the caller's own keys. Opus runs at low effort: on a scratchpad,
# waiting is the bigger cost.
AUTO = (_at_low_effort(OPUS), HAIKU, FREE)
# Opus costs about 40 times as much as Haiku, so this server does not pay for it.
AUTO_ON_SERVER_KEYS = (HAIKU, FREE)


def models_for(model_id: str) -> tuple[CatalogModel, ...]:
    """The models that may serve a request for `model_id`. Empty when the id is unknown.

    Only `auto` spans several models. An explicit choice is honored or fails.
    """
    if model_id == AUTO_MODEL_ID:
        return AUTO
    return tuple(model for model in MODELS if model.id == model_id)


def models_paid_by_server(model_id: str) -> tuple[CatalogModel, ...]:
    """The models this server's own keys may serve for `model_id`. Empty: the caller has to pay."""
    if model_id == AUTO_MODEL_ID:
        return AUTO_ON_SERVER_KEYS
    return tuple(model for model in (FREE, *FREE_MODELS) if model.id == model_id)
