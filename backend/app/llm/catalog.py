"""The models InnKI offers, and the routes that can serve each one, best first.

Pure data: change models here and nowhere else. Slugs were checked against
https://openrouter.ai/api/v1/models and Groq's /models on 2026-12-22.
"""

from dataclasses import dataclass, replace
from typing import Literal

from app.llm.types import Effort

# Who gets billed. A user can bring their own key for the first two.
Account = Literal["anthropic", "openrouter", "groq"]

# Where a request goes. OpenRouter has two endpoints: Claude uses the Anthropic-compatible one,
# because only that one carries thinking blocks through a tool loop unchanged.
Endpoint = Literal["anthropic", "openrouter-claude", "openrouter", "groq"]

ACCOUNT_FOR_ENDPOINT: dict[Endpoint, Account] = {
    "anthropic": "anthropic",
    "openrouter-claude": "openrouter",
    "openrouter": "openrouter",
    "groq": "groq",
}

Tier = Literal["fast", "balanced", "deep"]

AUTO_MODEL_ID = "auto"


@dataclass(frozen=True)
class RouteSpec:
    endpoint: Endpoint
    model: str
    effort: Effort | None = None
    # Includes thinking. Generous, because running out means the answer is lost.
    max_tokens: int = 16_000


@dataclass(frozen=True)
class CatalogModel:
    id: str
    label: str
    provider: str
    tier: Tier
    routes: tuple[RouteSpec, ...]
    vision: bool = True


def _claude(
    model_id: str, label: str, tier: Tier, openrouter_slug: str, effort: Effort, max_tokens: int
) -> CatalogModel:
    return CatalogModel(
        id=model_id,
        label=label,
        provider="Anthropic",
        tier=tier,
        routes=(
            RouteSpec("anthropic", model_id, effort, max_tokens),
            RouteSpec("openrouter-claude", openrouter_slug, effort, max_tokens),
        ),
    )


# UNCONFIRMED: `claude-opus-5-6` and `claude-sonnet-5-6` follow Anthropic's naming pattern, but
# were not checked against the Anthropic API (no key was available). If one is wrong, that route
# answers 404 and the chain moves on to OpenRouter, whose slugs are confirmed.
OPUS = _claude(
    "claude-opus-5-6",
    "Claude Opus 5.6",
    "balanced",
    "anthropic/claude-opus-5.6",
    effort="medium",
    max_tokens=16_000,
)
SONNET = _claude(
    "claude-sonnet-5-6",
    "Claude Sonnet 5.6",
    "balanced",
    "anthropic/claude-sonnet-5.6",
    effort="medium",
    max_tokens=16_000,
)
HAIKU = _claude(
    "claude-haiku-5-5",
    "Claude Haiku 5.5",
    "fast",
    "anthropic/claude-haiku-5.5",
    effort="medium",
    max_tokens=16_000,
)
FABLE = _claude(
    "claude-fable-5-1",
    "Claude Fable 5.1",
    "deep",
    "anthropic/claude-fable-5.1",
    effort="high",
    max_tokens=32_000,
)
FREE = CatalogModel(
    id="free",
    label="Free model",
    provider="OpenRouter / Groq",
    tier="fast",
    routes=(
        # Free pools are shared by everyone and often full, so several are worth trying. Left out:
        # particle-ai/particle-1:free, which answers images with random tokens.
        RouteSpec("openrouter", "google/gemma-4-31b-it:free", max_tokens=8_000),
        RouteSpec("openrouter", "nvidia/nemotron-3.5-super-vl:free", max_tokens=8_000),
        RouteSpec("openrouter", "google/gemma-4-26b-a4b-it:free", max_tokens=8_000),
        # Usually up, but the free tier allows about one model call per minute for this whole
        # server: 7000 input and 1000 output tokens. Asking for more output is refused outright.
        RouteSpec("groq", "qwen/qwen3.8-27b", effort="low", max_tokens=1_000),
    ),
)

MODELS = (OPUS, SONNET, HAIKU, FABLE, FREE)


def _at_low_effort(model: CatalogModel) -> CatalogModel:
    return replace(model, routes=tuple(replace(route, effort="low") for route in model.routes))


# What `auto` tries, in order. Opus runs at low effort: on a scratchpad, waiting is the bigger cost.
AUTO = (_at_low_effort(OPUS), HAIKU, FREE)


def models_for(model_id: str) -> tuple[CatalogModel, ...]:
    """The models that may serve a request for `model_id`. Empty when the id is unknown.

    Only `auto` spans several models. An explicit choice is honored or fails.
    """
    if model_id == AUTO_MODEL_ID:
        return AUTO
    return tuple(model for model in MODELS if model.id == model_id)
