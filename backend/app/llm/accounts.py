"""The AI services a user can bring an account of, and the key to such an account.

All but one are reached through the OpenAI-compatible API that they offer themselves. Claude goes
through Anthropic's own API, at Anthropic as well as at OpenRouter. Users cannot connect the
services that only this server has accounts at, for their free models.
"""

import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Literal

from app.core.errors import InvalidRequest
from app.llm.public_http import check_base_url

Account = Literal[
    "openrouter",
    "anthropic",
    "openai",
    "google",
    "groq",
    "nvidia",
    "mistral",
    "deepseek",
    "xai",
    "custom",
]

ServerService = Literal["cloudflare", "requesty", "vercel", "zai"]
# Cloudflare's address names the account.
CLOUDFLARE_URL = "https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1"


@dataclass(frozen=True)
class Service:
    label: str
    # None: it comes with the key.
    base_url: str | None
    # Most services allow the longest answer when no limit is named. OpenRouter then wants to see
    # credit for all of it, and NVIDIA may stop after 1,024 tokens.
    max_tokens: int | None = None


SERVICES: Mapping[Account, Service] = {
    "openrouter": Service("OpenRouter", "https://openrouter.ai/api/v1", max_tokens=8_000),
    "anthropic": Service("Anthropic", "https://api.anthropic.com", max_tokens=16_000),
    "openai": Service("OpenAI", "https://api.openai.com/v1"),
    "google": Service("Google", "https://generativelanguage.googleapis.com/v1beta/openai"),
    "groq": Service("Groq", "https://api.groq.com/openai/v1"),
    "nvidia": Service("NVIDIA", "https://integrate.api.nvidia.com/v1", max_tokens=8_000),
    "mistral": Service("Mistral", "https://api.mistral.ai/v1"),
    "deepseek": Service("DeepSeek", "https://api.deepseek.com/v1"),
    "xai": Service("xAI", "https://api.x.ai/v1"),
    "custom": Service("Your AI service", None),
}

SERVER_SERVICES: Mapping[ServerService, Service] = {
    "cloudflare": Service("Cloudflare", None),
    "requesty": Service("Requesty", "https://router.requesty.ai/v1"),
    "vercel": Service("Vercel", "https://ai-gateway.vercel.sh/v1"),
    "zai": Service("Z.ai", "https://api.z.ai/api/paas/v4"),
}

ALL_SERVICES: Mapping[Account | ServerService, Service] = {**SERVICES, **SERVER_SERVICES}

# It travels in an HTTP header.
_VALID_KEY = re.compile(r"[\x21-\x7e]{1,512}")


@dataclass(frozen=True)
class AccountKey:
    api_key: str = field(repr=False)
    # Only where the service has no address of its own: `custom` and Cloudflare.
    base_url: str | None = None


@dataclass(frozen=True)
class OwnKeys:
    """The keys a caller brings."""

    by_account: Mapping[Account, AccountKey] = field(default_factory=dict)
    # Whether they may have saved more than could be read just now.
    is_incomplete: bool = False


def account_key(account: Account, api_key: str, base_url: str | None = None) -> AccountKey:
    """A key as the user gave it. Raises InvalidRequest when it cannot work."""
    api_key = api_key.strip()
    if not _VALID_KEY.fullmatch(api_key):
        raise InvalidRequest("This does not look like an API key.")
    if account != "custom":
        return AccountKey(api_key)
    if not base_url:
        raise InvalidRequest("Enter the address of your AI service.")
    return AccountKey(api_key, check_base_url(base_url))
