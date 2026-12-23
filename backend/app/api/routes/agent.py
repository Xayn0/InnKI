"""Runs the assistant and streams what it does as Server-Sent Events."""

from collections.abc import AsyncGenerator
from contextlib import aclosing

from fastapi import APIRouter
from sse_starlette import EventSourceResponse, ServerSentEvent

from app.agent.runner import AgentEvents
from app.api.deps import CallerDep, Guest, ServicesDep, UserKeysDep
from app.api.run_upload import RunRequestDep

router = APIRouter()


@router.post("/agent/runs", response_class=EventSourceResponse)
async def create_run(
    run: RunRequestDep, caller: CallerDep, services: ServicesDep, user_keys: UserKeysDep
) -> EventSourceResponse:
    chain = services.gateway.open_chain(run.model, user_keys, is_guest=isinstance(caller, Guest))
    return EventSourceResponse(_frames(services.runner.start(run, chain)))


async def _frames(events: AgentEvents) -> AsyncGenerator[ServerSentEvent, None]:
    # The response cancels this generator when the client disconnects. Closing `events` along
    # with it is what stops the model call.
    async with aclosing(events):
        async for event in events:
            data = event.model_dump_json(by_alias=True, exclude_none=True)
            yield ServerSentEvent(event=event.type, data=data)
