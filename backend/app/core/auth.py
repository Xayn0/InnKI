"""Verifies Supabase access tokens against the project's public signing keys (JWKS).

Supabase signs access tokens with an asymmetric key, so this server needs no shared secret.
"""

import asyncio
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import httpx
import jwt

from app.core.errors import AuthenticationError, ServiceUnavailable

logger = logging.getLogger(__name__)

ALGORITHMS = ["ES256", "RS256"]
AUDIENCE = "authenticated"
# The one entry of the `amr` claim that says nothing about who is at the keyboard.
TOKEN_REFRESH = "token_refresh"


@dataclass(frozen=True)
class AuthenticatedUser:
    id: str
    # Kept to call Supabase as this user (row-level security applies). Never log it.
    access_token: str = field(repr=False)
    # When this session last saw a password, a Google sign-in or an emailed link (Unix time). Zero
    # if the token does not say.
    signed_in_at: float = 0


class TokenVerifier:
    """Checks signature, issuer, audience and expiry. Caches the signing keys."""

    KEYS_TTL_S = 600
    # A token with an unknown key id triggers a refetch, in case keys were rotated. This floor
    # keeps garbage tokens from turning into one JWKS request each.
    MIN_REFRESH_INTERVAL_S = 30
    # How soon to ask again after Supabase could not be reached. Without this pause, every request
    # during an outage would wait for a timeout of its own.
    RETRY_INTERVAL_S = 5

    def __init__(
        self,
        supabase_url: str,
        http: httpx.AsyncClient,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._issuer = f"{supabase_url}/auth/v1"
        self._http = http
        self._clock = clock
        self._keys: dict[str, jwt.PyJWK] = {}
        self._fetched_at = float("-inf")
        self._next_refresh_at = float("-inf")
        self._is_unreachable = False
        self._refresh_lock = asyncio.Lock()

    async def verify(self, token: str) -> AuthenticatedUser:
        try:
            key = await self._signing_key(jwt.get_unverified_header(token).get("kid"))
            claims: dict[str, Any] = jwt.decode(
                token,
                key,
                algorithms=ALGORITHMS,
                audience=AUDIENCE,
                issuer=self._issuer,
                options={"require": ["exp", "sub"]},
            )
        except jwt.ExpiredSignatureError as error:
            raise AuthenticationError("Your session has expired. Sign in again.") from error
        except jwt.PyJWTError as error:
            raise AuthenticationError("The access token is not valid.") from error
        return AuthenticatedUser(
            id=claims["sub"], access_token=token, signed_in_at=_signed_in_at(claims)
        )

    async def _signing_key(self, key_id: str | None) -> jwt.PyJWK:
        if key_id not in self._keys or self._clock() - self._fetched_at > self.KEYS_TTL_S:
            try:
                await self._refresh()
            except ServiceUnavailable:
                if key_id not in self._keys:
                    raise
                logger.warning("The signing keys cannot be refreshed, using the cached ones")
        key = self._keys.get(key_id) if key_id else None
        if key is None:
            raise AuthenticationError("The access token is not valid.")
        return key

    async def _refresh(self) -> None:
        async with self._refresh_lock:
            if self._clock() < self._next_refresh_at:
                if self._is_unreachable:
                    raise ServiceUnavailable("Sign-in cannot be checked right now.")
                return
            try:
                response = await self._http.get(f"{self._issuer}/.well-known/jwks.json")
                response.raise_for_status()
                key_set = jwt.PyJWKSet.from_dict(response.json())
            except (httpx.HTTPError, ValueError, jwt.PyJWTError) as error:
                self._is_unreachable = True
                self._next_refresh_at = self._clock() + self.RETRY_INTERVAL_S
                raise ServiceUnavailable("Sign-in cannot be checked right now.") from error
            self._keys = {key.key_id: key for key in key_set.keys if key.key_id}
            self._is_unreachable = False
            self._fetched_at = self._clock()
            self._next_refresh_at = self._fetched_at + self.MIN_REFRESH_INTERVAL_S


def _signed_in_at(claims: dict[str, Any]) -> float:
    """From `amr`, the list of the ways and times the user proved who they are."""
    proofs = [proof for proof in claims.get("amr") or () if proof["method"] != TOKEN_REFRESH]
    return max((proof["timestamp"] for proof in proofs), default=0)
