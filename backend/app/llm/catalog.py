"""The models InnKI offers, and the routes that can serve each one, best first.

Pure data: change models here and nowhere else. Names and prices were checked on 2026-12-23 against
https://platform.claude.com/docs/en/models/overview,
https://platform.claude.com/docs/en/about-claude/pricing, https://openrouter.ai/api/v1/models
(which charges the same) and Groq's /models; Cloudflare's and Z.ai's on 2026-12-24 against
https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/ and
https://docs.z.ai/guides/vlm/glm-4.6v.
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
FREE = CatalogModel(
    id="free",
    label="Free model",
    tier="fast",
    # In the order they are asked. The notes are measurements of 2026-12-24, each request with two
    # pictures and a tool. Not used: openrouter/free, which picks a model at random, and
    # nvidia/nemotron-3-nano-omni, which sent nothing in 60 seconds.
    routes=(
        # First, because its allowance belongs to this server alone (10,000 neurons a day, about 75
        # questions), and nothing sent there is trained on. Not measured: there was no key yet.
        RouteSpec("cloudflare", "@cf/google/gemma-4-26b-a4b-it", max_tokens=8_000),
        # Answered half of the samples over half an hour, all pictures read right in 5 to 8
        # seconds, while gemma and nemotron were full or down every time. A day earlier it answered
        # pictures with random tokens.
        RouteSpec("openrouter", "particle-ai/particle-1:free", max_tokens=8_000),
        # Full (429) or down (503) at every try. Refusing takes under a second, so they stay for
        # the hours when they have room.
        RouteSpec("openrouter", "google/gemma-4-31b-it:free", max_tokens=8_000),
        RouteSpec("openrouter", "google/gemma-4-26b-a4b-it:free", max_tokens=8_000),
        RouteSpec("openrouter", "nvidia/nemotron-3.5-super-vl:free", max_tokens=8_000),
        # Not measured: there was no key yet. Takes about one request at a time.
        RouteSpec("zai", "glm-4.6v-flash", max_tokens=8_000),
        # Right in 2 seconds, but last: the free tier allows about one model call per minute for
        # this whole server, 7000 input tokens with 2048 for each image, and 1000 output tokens. A
        # request for more is refused outright.
        RouteSpec("groq", "qwen/qwen3.8-27b", effort="low", max_tokens=1_000, prompt_form="short"),
    ),
)

MODELS = (OPUS, SONNET, HAIKU, FABLE, FREE)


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
    return (FREE,) if model_id == FREE.id else ()
