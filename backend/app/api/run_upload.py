"""Reads the body of a run request, the one large upload this API accepts.

FastAPI would read and parse a body before any dependency has run. Doing it here puts the rate limit
first, so refused callers cost next to nothing, and bounds the memory that uploads can take.
"""

import asyncio
from typing import Annotated

from fastapi import Depends, Request
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from starlette.requests import ClientDisconnect

from app.agent.protocol import AgentRunRequest
from app.api.deps import ServicesDep, limit_runs
from app.core.errors import InvalidRequest, ServiceUnavailable

# Together with the size limit, this caps the memory held by uploads in progress.
MAX_CONCURRENT_UPLOADS = 8
# From the first byte to the last, including the wait for a free slot.
UPLOAD_TIMEOUT_S = 45.0

# A run has few JSON values: its size comes from the image and from texts. Parsing 11 MB of tiny
# values, on the other hand, takes a gigabyte. Every value needs one of these characters.
VALUE_MARKS = (b",", b"[", b"{")
MAX_VALUE_MARKS = 200_000
# Above this, naming every problem would cost more than the request itself.
MAX_LISTED_PROBLEMS = 20


async def read_run_request(
    request: Request, services: ServicesDep, _: Annotated[None, Depends(limit_runs)]
) -> AgentRunRequest:
    # Browsers ask for permission (CORS) before sending JSON to another origin, but not before
    # sending plain text. Accepting that would let any website start runs as its visitors.
    content_type = request.headers.get("Content-Type", "").partition(";")[0].strip().lower()
    if content_type != "application/json":
        raise InvalidRequest("Expected a JSON body with 'Content-Type: application/json'.")
    try:
        async with asyncio.timeout(UPLOAD_TIMEOUT_S), services.upload_slots:
            # Not request.body(), which would keep the bytes for as long as the run streams.
            return _parse(b"".join([chunk async for chunk in request.stream()]))
    except TimeoutError as error:
        raise ServiceUnavailable("The upload took too long. Please try again.") from error
    except ClientDisconnect as error:
        raise InvalidRequest("The upload was cut off.") from error


RunRequestDep = Annotated[AgentRunRequest, Depends(read_run_request)]


def _parse(body: bytes) -> AgentRunRequest:
    if sum(map(body.count, VALUE_MARKS)) > MAX_VALUE_MARKS:
        raise InvalidRequest("The request has too many parts.")
    try:
        return AgentRunRequest.model_validate_json(body)
    except ValidationError as error:
        if error.error_count() > MAX_LISTED_PROBLEMS:
            raise InvalidRequest("The request does not have the expected form.") from error
        problems = error.errors(include_url=False, include_input=False, include_context=False)
        raise RequestValidationError(
            [{**problem, "loc": ("body", *problem["loc"])} for problem in problems]
        ) from error
