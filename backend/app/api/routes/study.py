from collections.abc import AsyncGenerator
from contextlib import aclosing
from typing import Annotated

from fastapi import APIRouter, Depends
from sse_starlette import EventSourceResponse, ServerSentEvent

from app.api.deps import CallerDep, Guest, OwnKeysDep, ServicesDep, limit_runs
from app.study.schemas import (
    StudyChatEvent,
    StudyChatRequest,
    StudyReviewRequest,
    StudyReviewResponse,
)
from app.study.service import run_review, stream_chat

router = APIRouter()


@router.post("/study/review", response_model=StudyReviewResponse)
async def create_review(
    request: StudyReviewRequest,
    caller: CallerDep,
    services: ServicesDep,
    own_keys: OwnKeysDep,
    _: Annotated[None, Depends(limit_runs)],
) -> StudyReviewResponse:
    user_id = None if isinstance(caller, Guest) else caller.id
    chain = services.gateway.open_chain(request.model, own_keys.by_account)
    record = services.run_ledger.open(chain, user_id)
    await record.reserve()
    return await run_review(request, chain, record.finish)


@router.post("/study/chat", response_class=EventSourceResponse)
async def create_chat(
    request: StudyChatRequest,
    caller: CallerDep,
    services: ServicesDep,
    own_keys: OwnKeysDep,
    _: Annotated[None, Depends(limit_runs)],
) -> EventSourceResponse:
    user_id = None if isinstance(caller, Guest) else caller.id
    chain = services.gateway.open_chain(request.model, own_keys.by_account)
    record = services.run_ledger.open(chain, user_id)
    events = stream_chat(request, chain, record.finish)
    await record.reserve()
    return EventSourceResponse(_frames(events))


async def _frames(
    events: AsyncGenerator[StudyChatEvent, None],
) -> AsyncGenerator[ServerSentEvent, None]:
    async with aclosing(events) as stream:
        async for event in stream:
            data = event.model_dump_json(by_alias=True, exclude_none=True)
            yield ServerSentEvent(event=event.type, data=data)
