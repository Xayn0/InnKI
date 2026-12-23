"""What a signed-in user can see and do about their account: its plan and usage, and deleting it."""

import logging
import time

import httpx
from pydantic import BaseModel, ConfigDict, TypeAdapter, ValidationError

from app.core.auth import AuthenticatedUser
from app.core.errors import (
    AuthenticationError,
    InvalidRequest,
    ReauthenticationRequired,
    ServiceUnavailable,
)
from app.users.server_access import ServerAccess

logger = logging.getLogger(__name__)

# Whoever finds an unlocked device must not be able to delete the account on it.
MAX_SIGN_IN_AGE_S = 15 * 60

ASSETS_BUCKET = "assets"
# The most that Supabase lists or deletes in one request.
MAX_FILES_PER_REQUEST = 1_000
# Far more than an account can hold. Only so that this ends in any case.
MAX_FILE_REQUESTS = 20
DELETE_TIMEOUT_S = 30.0


class AccountUsage(BaseModel):
    """A row of the database function `account_usage`. A limit of None means unlimited."""

    model_config = ConfigDict(frozen=True)

    plan_id: str
    plan_name: str
    period_start: str
    period_end: str
    ai_runs_used: int
    ai_runs_limit: int | None
    storage_used_bytes: int
    storage_limit_bytes: int | None


_ACCOUNT_USAGE_LIST = TypeAdapter(list[AccountUsage])


class AccountService:
    def __init__(
        self,
        supabase_url: str,
        anon_key: str,
        http: httpx.AsyncClient,
        server: ServerAccess | None,
    ) -> None:
        """Without `server`, accounts cannot be deleted."""
        self._url = supabase_url
        self._anon_key = anon_key
        self._http = http
        self._server = server

    async def usage(self, user: AuthenticatedUser) -> AccountUsage:
        response = await self._ask_as(user, "POST", "/rest/v1/rpc/account_usage")
        try:
            rows = _ACCOUNT_USAGE_LIST.validate_json(response.content)
        except ValidationError as error:
            raise ServiceUnavailable("Your account cannot be reached right now.") from error
        if not rows:
            raise ServiceUnavailable("Your account cannot be reached right now.")
        return rows[0]

    async def delete(self, user: AuthenticatedUser, email: str) -> None:
        """Delete the account with all files and data. `email` is what the user typed to confirm."""
        if self._server is None:
            raise ServiceUnavailable("Accounts cannot be deleted right now.")
        if time.time() - user.signed_in_at > MAX_SIGN_IN_AGE_S:
            raise ReauthenticationRequired("Sign in again to delete your account.")
        # Asked rather than read from the token, which may be older than the last change. This also
        # refuses tokens of a session that was signed out.
        address = (await self._ask_as(user, "GET", "/auth/v1/user")).json().get("email") or ""
        if email.strip().casefold() != address.casefold():
            raise InvalidRequest("This is not the email address of your account.")

        try:
            # The files come first. If that fails, the user is still there and can try again.
            await self._delete_files(self._server, user.id)
            await self._server.request(
                "DELETE", f"/auth/v1/admin/users/{user.id}", timeout_s=DELETE_TIMEOUT_S
            )
        except httpx.HTTPError as error:
            raise ServiceUnavailable(
                "Your account could not be deleted completely. Please try again."
            ) from error
        await self._delete_late_files(self._server, user.id)

    async def _delete_late_files(self, server: ServerAccess, user_id: str) -> None:
        """What another device uploaded meanwhile. Without the user, no more files can arrive."""
        try:
            await self._delete_files(server, user_id)
        except (httpx.HTTPError, ServiceUnavailable) as error:
            logger.error("Files of the deleted account %s may be left", user_id, exc_info=error)

    async def _delete_files(self, server: ServerAccess, user_id: str) -> None:
        """The database deletes everything else together with the user, but not the files."""
        for _ in range(MAX_FILE_REQUESTS):
            listed = await server.request(
                "POST",
                f"/storage/v1/object/list-v2/{ASSETS_BUCKET}",
                json={"prefix": f"{user_id}/", "limit": MAX_FILES_PER_REQUEST},
                timeout_s=DELETE_TIMEOUT_S,
            )
            paths = [file["name"] for file in listed.json()["objects"]]
            if not paths:
                return
            await server.request(
                "DELETE",
                f"/storage/v1/object/{ASSETS_BUCKET}",
                json={"prefixes": paths},
                timeout_s=DELETE_TIMEOUT_S,
            )
        raise ServiceUnavailable("Your files could not all be deleted. Please try again.")

    async def _ask_as(self, user: AuthenticatedUser, method: str, path: str) -> httpx.Response:
        """With the user's own token, so row-level security decides what comes back."""
        headers = {"apikey": self._anon_key, "Authorization": f"Bearer {user.access_token}"}
        try:
            response = await self._http.request(method, self._url + path, headers=headers)
            if response.status_code in (401, 403):
                raise AuthenticationError("Your session has ended. Sign in again.")
            return response.raise_for_status()
        except httpx.HTTPError as error:
            raise ServiceUnavailable("Your account cannot be reached right now.") from error
