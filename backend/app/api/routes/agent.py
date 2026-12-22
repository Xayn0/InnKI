"""Runs the assistant and streams what it does as Server-Sent Events."""

from collections.abc import AsyncGenerator
from contextlib import aclosing

from fastapi import APIRouter, Depends
from sse_starlette import EventSourceResponse, ServerSentEvent

from app.agent.protocol import AgentRunRequest
from app.agent.runner import AgentEvents
from app.api.deps import ServicesDep, UserKeysDep, limit_runs

router = APIRouter()


@router.post("/agent/runs", dependencies=[Depends(limit_runs)], response_class=EventSourceResponse)
async def create_run(
    run: AgentRunRequest, services: ServicesDep, user_keys: UserKeysDep
) -> EventSourceResponse:
    chain = services.gateway.open_chain(run.model, user_keys)
    return EventSourceResponse(_frames(services.runner.start(run, chain)))


async def _frames(events: AgentEvents) -> AsyncGenerator[ServerSentEvent, None]:
    # The response cancels this generator when the client disconnects. Closing `events` along
    # with it is what stops the model call.
    async with aclosing(events):
        async for event in events:
            data = event.model_dump_json(by_alias=True, exclude_none=True)
            yield ServerSentEvent(event=event.type, data=data)
