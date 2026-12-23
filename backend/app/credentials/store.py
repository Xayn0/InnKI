"""Encrypted user keys in Supabase (Repository).

Requests go through PostgREST with the user's own access token, so row-level security decides
what is visible and this server needs no privileged database key.
"""

from dataclasses import dataclass
from typing import Any

import httpx

from app.core.auth import AuthenticatedUser
from app.core.errors import ServiceUnavailable


@dataclass(frozen=True)
class StoredCredential:
    provider: str
    ciphertext: str
    updated_at: str
    base_url: str | None = None


class CredentialStore:
    COLUMNS = "provider,ciphertext,base_url,updated_at"

    def __init__(self, supabase_url: str, anon_key: str, http: httpx.AsyncClient) -> None:
        self._url = f"{supabase_url}/rest/v1/provider_credentials"
        self._anon_key = anon_key
        self._http = http

    async def find_all(self, user: AuthenticatedUser) -> list[StoredCredential]:
        return await self._request("GET", user, params={"select": self.COLUMNS})

    async def save(
        self, user: AuthenticatedUser, provider: str, ciphertext: str, base_url: str | None
    ) -> StoredCredential:
        rows = await self._request(
            "POST",
            user,
            params={"select": self.COLUMNS, "on_conflict": "owner_id,provider"},
            prefer="resolution=merge-duplicates,return=representation",
            json={"provider": provider, "ciphertext": ciphertext, "base_url": base_url},
        )
        return rows[0]

    async def delete(self, user: AuthenticatedUser, provider: str) -> None:
        await self._request("DELETE", user, params={"provider": f"eq.{provider}"})

    async def _request(
        self,
        method: str,
        user: AuthenticatedUser,
        *,
        params: dict[str, str],
        prefer: str | None = None,
        json: dict[str, Any] | None = None,
    ) -> list[StoredCredential]:
        headers = {"apikey": self._anon_key, "Authorization": f"Bearer {user.access_token}"}
        if prefer:
            headers["Prefer"] = prefer
        try:
            response = await self._http.request(
                method, self._url, params=params, json=json, headers=headers
            )
            response.raise_for_status()
        except httpx.HTTPError as error:
            raise ServiceUnavailable("Your saved keys cannot be reached right now.") from error
        return [StoredCredential(**row) for row in response.json()] if response.content else []
