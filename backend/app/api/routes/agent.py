"""Runs the assistant and streams what it does as Server-Sent Events."""

from collections.abc import AsyncGenerator
from contextlib import aclosing

from fastapi import APIRouter
from sse_starlette import EventSourceResponse, ServerSentEvent

from app.agent.runner import AgentEvents
from app.api.deps import CallerDep, Guest, OwnKeysDep, ServicesDep
from app.api.run_upload import RunRequestDep

router = APIRouter()


@router.post("/agent/runs", response_class=EventSourceResponse)
async def create_run(
    run: RunRequestDep, caller: CallerDep, services: ServicesDep, own_keys: OwnKeysDep
) -> EventSourceResponse:
    user_id = None if isinstance(caller, Guest) else caller.id
    chain = services.gateway.open_chain(run.model, own_keys.by_account, is_guest=user_id is None)
    record = services.run_ledger.open(chain, user_id)
    # Checks the request, so an invalid one does not use up the allowance. The work begins when the
    # events are read.
    events = services.runner.start(
        run, chain, misses_own_keys=own_keys.is_incomplete, on_end=record.finish
    )
    await record.reserve()
    return EventSourceResponse(_frames(events))


async def _frames(events: AgentEvents) -> AsyncGenerator[ServerSentEvent, None]:
    # The response cancels this generator when the client disconnects. Closing `events` along
    # with it is what stops the model call.
    async with aclosing(events):
        async for event in events:
            data = event.model_dump_json(by_alias=True, exclude_none=True)
            yield ServerSentEvent(event=event.type, data=data)
