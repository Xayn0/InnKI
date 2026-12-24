"""The record of every AI run, and the monthly allowance of each plan (Repository).

A run of a signed-in user at our expense is booked before it starts, in one database transaction
that also counts the others, so parallel requests cannot exceed the allowance. Every run is written
down when it ends, in the background. When the database cannot be asked, the run goes on, and the
rate limit and the daily budget still apply.
"""

import asyncio
import logging
import uuid
from datetime import UTC, datetime
from typing import Any

import httpx
from pydantic import BaseModel, ConfigDict, TypeAdapter, ValidationError

from app.agent.runner import RunReport
from app.core.errors import AuthenticationError, PlanLimitReached
from app.llm.budget import spent_on
from app.llm.chain import FallbackChain, Route
from app.users.server_access import ServerAccess

logger = logging.getLogger(__name__)

# The user is waiting for their answer meanwhile.
RESERVE_TIMEOUT_S = 2.0
# How long a shutdown waits for the last records.
CLOSE_TIMEOUT_S = 5.0


class Allowance(BaseModel):
    model_config = ConfigDict(frozen=True)

    is_allowed: bool
    run_limit: int | None
    plan_name: str
    renews_at: datetime


_ALLOWANCE_LIST = TypeAdapter(list[Allowance])


class RunLedger:
    def __init__(self, server: ServerAccess | None) -> None:
        """Without `server`, nothing is recorded or limited."""
        self._server = server
        self._pending: set[asyncio.Task[None]] = set()

    def open(self, chain: FallbackChain, user_id: str | None) -> "RunRecord":
        """The record of a new run. `user_id` is None for guests."""
        return RunRecord(self, chain, user_id)

    async def reserve(self, run_id: str, user_id: str) -> Allowance | None:
        """Book a run if the user's plan allows another one. None when nobody can say."""
        if self._server is None:
            return None
        try:
            response = await self._server.request(
                "POST",
                "/rest/v1/rpc/reserve_ai_run",
                json={"run_id": run_id, "account_id": user_id},
                timeout_s=RESERVE_TIMEOUT_S,
            )
        except httpx.HTTPError as error:
            if _is_missing_user(error):
                # A token stays valid for up to an hour after its account was deleted.
                raise AuthenticationError("This account no longer exists.") from error
            logger.warning("The allowance could not be checked, the run goes on", exc_info=error)
            return None
        try:
            rows = _ALLOWANCE_LIST.validate_json(response.content)
        except ValidationError as error:
            logger.warning(
                "The allowance answer could not be read, the run goes on", exc_info=error
            )
            return None
        if not rows:
            logger.warning("The allowance answer was empty, the run goes on")
            return None
        return rows[0]

    def save(self, row: dict[str, Any]) -> None:
        """Write a finished run down, in the background."""
        if self._server is None:
            return
        task = asyncio.create_task(self._save(self._server, row))
        self._pending.add(task)
        task.add_done_callback(self._pending.discard)

    async def aclose(self) -> None:
        if self._pending:
            await asyncio.wait(self._pending, timeout=CLOSE_TIMEOUT_S)

    async def _save(self, server: ServerAccess, row: dict[str, Any]) -> None:
        try:
            await server.request(
                "POST",
                "/rest/v1/ai_runs",
                params={"on_conflict": "id"},
                prefer="resolution=merge-duplicates,return=minimal",
                json=row,
            )
        except httpx.HTTPError as error:
            logger.warning("A run was not recorded", exc_info=error)


class RunRecord:
    """One run in the ledger."""

    def __init__(self, ledger: RunLedger, chain: FallbackChain, user_id: str | None) -> None:
        self._ledger = ledger
        self._chain = chain
        self._user_id = user_id
        self._id = str(uuid.uuid4())
        self._started_at = datetime.now(UTC)

    async def reserve(self) -> None:
        """Book the run if it may cost us something. Raises PlanLimitReached.

        Users who have used up their allowance can go on with their own AI account.
        """
        if self._user_id is None or all(route.uses_own_key for route in self._chain.routes):
            return
        allowance = await self._ledger.reserve(self._id, self._user_id)
        if allowance is None or allowance.is_allowed:
            return
        self._chain.use_own_keys_only()
        if not self._chain.routes:
            raise PlanLimitReached(_describe_limit(allowance))

    def finish(self, report: RunReport) -> None:
        answered = self._chain.pinned
        # Before a model answered, the route that is tried first tells whose account it was.
        route = answered or next(iter(self._chain.routes), None)
        is_ours = route is None or not route.uses_own_key
        self._ledger.save(
            {
                "id": self._id,
                "user_id": self._user_id,
                "is_guest": self._user_id is None,
                "status": report.status,
                "error_code": report.error_code,
                "service": answered and answered.spec.account,
                "model": answered and _model_name(answered),
                "paid_by": "innki" if is_ours else "user",
                # Nobody pays for models that were all busy. A run that the user stopped does count,
                # because otherwise stopping early would be a way around the limit. When a question
                # is asked again with other notes, only the second run counts.
                "counts_toward_plan": is_ours
                and not report.is_continued
                and (answered is not None or report.status == "cancelled"),
                "input_tokens": report.usage.input_tokens,
                "output_tokens": report.usage.output_tokens,
                "cost_usd": round(spent_on(route.provider for route in self._chain.routes), 6),
                "duration_ms": round(report.seconds * 1000),
                "started_at": self._started_at.isoformat(),
            }
        )


def _model_name(route: Route) -> str:
    """The same for a model whichever service ran it, except for free ones."""
    if route.spec.account == "custom":
        # What someone runs on a server of their own is not for us to know.
        return "custom"
    return route.model.id if route.model.price else route.spec.model


def _describe_limit(allowance: Allowance) -> str:
    renews_at = allowance.renews_at.astimezone(UTC)
    return (
        f"You have used the {allowance.run_limit} AI answers that the {allowance.plan_name} plan "
        f"includes each month. They renew on {renews_at.day} {renews_at:%B %Y}. Until then, you "
        "can connect your own AI account in the settings."
    )


def _is_missing_user(error: httpx.HTTPError) -> bool:
    """PostgREST answers 409 when a foreign key points nowhere."""
    return isinstance(error, httpx.HTTPStatusError) and error.response.status_code == 409
