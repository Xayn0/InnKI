"""Models of the user's own account, by any name they give: "own:<account>:<its name there>"."""

import re
from collections.abc import Iterable

from app.llm.accounts import SERVICES, Account
from app.llm.catalog import MODELS, CatalogModel, Endpoint, RouteSpec
from app.llm.types import ModelName, PromptForm

_OWN_MODEL_ID = re.compile(r"own:([a-z]+):([\x21-\x7e]{1,180})")

# Services do not say in a common way what a model can do, so a request that is refused is made
# again in simpler forms.
_SIMPLER_FORMS: tuple[PromptForm, ...] = ("no-images", "no-tools", "text-only")

# Models for speech, pictures, search and moderation are listed with the others.
_CANNOT_CHAT = re.compile(
    r"embed|whisper|tts|transcri|moderation|rerank|dall-e|gpt-image|imagen|veo|sora", re.IGNORECASE
)
_MAX_LISTED = 2_000


def own_model(model_id: str) -> CatalogModel | None:
    """The model that an id stands for, or None when it is not the id of a user's own model."""
    match = _OWN_MODEL_ID.fullmatch(model_id)
    account = match and next((account for account in SERVICES if account == match[1]), None)
    if not match or not account:
        return None
    return CatalogModel(
        id=model_id, label=match[2], tier="balanced", routes=(_route(account, match[2]),)
    )


def chat_models(models: Iterable[ModelName]) -> list[ModelName]:
    """What is worth offering in a list. Users can still type any other name."""
    found = [model for model in models if not _CANNOT_CHAT.search(model.id)]
    return sorted(found, key=lambda model: model.label.lower())[:_MAX_LISTED]


def _route(account: Account, name: str) -> RouteSpec:
    endpoint: Endpoint = account
    if account == "openrouter" and name.startswith("anthropic/claude"):
        endpoint = "openrouter-claude"
    known = [route for model in MODELS for route in model.routes if model.price]
    for route in known:
        if (route.endpoint, route.model) == (endpoint, name):
            return route
    can_do_everything = endpoint in ("anthropic", "openrouter-claude")
    return RouteSpec(
        endpoint,
        name,
        max_tokens=SERVICES[account].max_tokens,
        simpler_forms=() if can_do_everything else _SIMPLER_FORMS,
    )
