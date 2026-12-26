from typing import Any

import httpx
from pydantic import SecretStr


class ServerAccess:
    def __init__(self, supabase_url: str, secret_key: SecretStr, http: httpx.AsyncClient) -> None:
        self._url = supabase_url
        self._secret_key = secret_key
        self._http = http

    async def request(
        self,
        method: str,
        path: str,
        *,
        json: Any = None,
        params: dict[str, str] | None = None,
        prefer: str | None = None,
        timeout_s: float = 5.0,
    ) -> httpx.Response:
        key = self._secret_key.get_secret_value()
        headers = {"apikey": key, "Authorization": f"Bearer {key}"}
        if prefer:
            headers["Prefer"] = prefer
        response = await self._http.request(
            method, self._url + path, json=json, params=params, headers=headers, timeout=timeout_s
        )
        return response.raise_for_status()
