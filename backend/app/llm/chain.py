"""Ordered provider fallback (Chain of Responsibility).

One chain serves one agent run. The first step tries the routes in order. The route that answers
is then pinned for the rest of the run: Claude's thinking blocks are only valid on the model that
wrote them, and switching models halfway through an answer would mislead the user. A pinned route
that is busy is waited for, unless it already wrote a part of this turn.
"""

import asyncio
import logging
from collections.abc import AsyncGenerator, Mapping, Sequence
from contextlib import aclosing
from dataclasses import dataclass

from app.llm.base import LLMError, LLMProvider
from app.llm.catalog import CatalogModel, RouteSpec
from app.llm.types import (
    Message,
    ModelRequest,
    Prompt,
    PromptSize,
    StreamEvent,
    TurnStarted,
    Waiting,
)

logger = logging.getLogger(__name__)

StreamEvents = AsyncGenerator[StreamEvent, None]
ChainEvents = AsyncGenerator[StreamEvent | Waiting, None]


@dataclass(frozen=True)
class Route:
    """A catalog route with the provider (and key) that will serve it."""

    model: CatalogModel
    spec: RouteSpec
    provider: LLMProvider
    uses_own_key: bool


@dataclass(frozen=True)
class FailedRoute:
    route: Route
    error: LLMError


class NoRouteAvailable(Exception):
    """Every route failed before producing anything, or there was none to try."""

    def __init__(self, failures: Sequence[FailedRoute]) -> None:
        super().__init__(f"{len(failures)} routes failed")
        self.failures = tuple(failures)


class FallbackChain:
    # How long a provider may take to accept a request before the next one is tried.
    START_TIMEOUT_S = 25.0
    # When every candidate failed, the ones that were merely busy are tried again after these
    # pauses, or later if they all ask for more time. Free models are busy often, and waiting
    # beats asking the user to press the button again.
    RETRY_DELAYS_S = (3.0, 12.0)

    def __init__(self, routes: Sequence[Route]) -> None:
        self.routes = tuple(routes)
        self.pinned: Route | None = None
        self._errors: dict[Route, LLMError] = {}

    @property
    def failures(self) -> list[FailedRoute]:
        """The routes that did not work, each with its latest error."""
        return [FailedRoute(route, error) for route, error in self._errors.items()]

    async def stream(
        self, prompts: Mapping[PromptSize, Prompt], steps: Sequence[Message] = ()
    ) -> ChainEvents:
        """Stream one model turn. `pinned` is set by the time TurnStarted is yielded.

        `steps` are the messages since the prompt: what the model did in this run and the results.

        TurnStarted comes again when a route accepted the request but had to be asked once more.
        Raises NoRouteAvailable when no route starts, and LLMError when the pinned route fails.
        """
        candidates = (self.pinned,) if self.pinned else self.routes
        has_output = False
        for delay in (0.0, *self.RETRY_DELAYS_S):
            pause = max(delay, min(map(self._requested_delay, candidates), default=0.0))
            if pause:
                yield Waiting(pause)
                await asyncio.sleep(pause)
            for route in candidates:
                request = _request(route.spec, prompts[route.spec.prompt_size], steps)
                try:
                    async with aclosing(self._attempt(route, request)) as events:
                        async for event in events:
                            has_output |= not isinstance(event, TurnStarted)
                            yield event
                    return
                except LLMError as error:
                    logger.warning("%s failed: %s", route.spec.model, error)
                    self._errors[route] = error
                    if has_output:
                        raise
                if self.pinned:
                    # It accepted the request and then failed, before writing anything.
                    candidates = (route,)
                    break
            candidates = tuple(route for route in candidates if self._errors[route].is_transient)
            if not candidates:
                break
        if self.pinned:
            raise self._errors[self.pinned]
        raise NoRouteAvailable(self.failures)

    async def _attempt(self, route: Route, request: ModelRequest) -> StreamEvents:
        """One try on one route, which is pinned as soon as it accepts the request."""
        async with aclosing(route.provider.stream(request)) as events:
            first_event = await self._first_event(events)
            self._errors.pop(route, None)
            self.pinned = route
            yield first_event
            async for event in events:
                yield event

    def _requested_delay(self, route: Route) -> float:
        error = self._errors.get(route)
        return (error and error.retry_after_s) or 0.0

    async def _first_event(self, events: StreamEvents) -> StreamEvent:
        try:
            async with asyncio.timeout(self.START_TIMEOUT_S):
                return await anext(events)
        except TimeoutError as error:
            raise LLMError("timed_out") from error
        except StopAsyncIteration as error:
            raise LLMError("unavailable") from error


def _request(spec: RouteSpec, prompt: Prompt, steps: Sequence[Message]) -> ModelRequest:
    return ModelRequest(
        model=spec.model,
        max_tokens=spec.max_tokens,
        effort=spec.effort,
        system=prompt.system,
        messages=(*prompt.messages, *steps),
        tools=prompt.tools,
    )
