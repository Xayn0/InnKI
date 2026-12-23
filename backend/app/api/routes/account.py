"""The account of a signed-in user: its plan and usage, and deleting it."""

from fastapi import APIRouter, status
from pydantic import Field

from app.agent.protocol import WireModel
from app.api.deps import AccountsDep, UserDep

router = APIRouter()


class Plan(WireModel):
    id: str
    name: str


class Period(WireModel):
    """The time for which the AI runs are counted, as ISO 8601 timestamps."""

    start: str
    end: str


class AiRuns(WireModel):
    used: int
    # None: unlimited. The same goes for the limit below.
    limit: int | None


class Storage(WireModel):
    used_bytes: int
    limit_bytes: int | None


class AccountResponse(WireModel):
    plan: Plan
    period: Period
    ai_runs: AiRuns
    storage: Storage


class DeleteAccountRequest(WireModel):
    # The longest address there can be.
    email: str = Field(max_length=320)


@router.get("/account")
async def get_account(user: UserDep, accounts: AccountsDep) -> AccountResponse:
    usage = await accounts.usage(user)
    return AccountResponse(
        plan=Plan(id=usage.plan_id, name=usage.plan_name),
        period=Period(start=usage.period_start, end=usage.period_end),
        ai_runs=AiRuns(used=usage.ai_runs_used, limit=usage.ai_runs_limit),
        storage=Storage(used_bytes=usage.storage_used_bytes, limit_bytes=usage.storage_limit_bytes),
    )


@router.delete("/account", status_code=status.HTTP_204_NO_CONTENT)
async def delete_account(body: DeleteAccountRequest, user: UserDep, accounts: AccountsDep) -> None:
    await accounts.delete(user, body.email)
