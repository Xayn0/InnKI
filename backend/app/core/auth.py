"""Verifies Supabase access tokens against the project's public signing keys (JWKS).

Supabase signs access tokens with an asymmetric key, so this server needs no shared secret.
"""

import asyncio
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import httpx
import jwt

from app.core.errors import AuthenticationError, ServiceUnavailable

ALGORITHMS = ["ES256", "RS256"]
AUDIENCE = "authenticated"


@dataclass(frozen=True)
class AuthenticatedUser:
    id: str
    # Kept to call Supabase as this user (row-level security applies). Never log it.
    access_token: str = field(repr=False)


class TokenVerifier:
    """Checks signature, issuer, audience and expiry. Caches the signing keys."""

    KEYS_TTL_S = 600
    # A token with an unknown key id triggers a refetch, in case keys were rotated. This floor
    # keeps garbage tokens from turning into one JWKS request each.
    MIN_REFRESH_INTERVAL_S = 30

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
        return AuthenticatedUser(id=claims["sub"], access_token=token)

    async def _signing_key(self, key_id: str | None) -> jwt.PyJWK:
        if key_id not in self._keys or self._age() > self.KEYS_TTL_S:
            await self._refresh()
        key = self._keys.get(key_id) if key_id else None
        if key is None:
            raise AuthenticationError("The access token is not valid.")
        return key

    async def _refresh(self) -> None:
        async with self._refresh_lock:
            if self._age() < self.MIN_REFRESH_INTERVAL_S:
                return
            try:
                response = await self._http.get(f"{self._issuer}/.well-known/jwks.json")
                response.raise_for_status()
                key_set = jwt.PyJWKSet.from_dict(response.json())
            except (httpx.HTTPError, ValueError, jwt.PyJWTError) as error:
                raise ServiceUnavailable("Sign-in cannot be checked right now.") from error
            self._keys = {key.key_id: key for key in key_set.keys if key.key_id}
            self._fetched_at = self._clock()

    def _age(self) -> float:
        return self._clock() - self._fetched_at
