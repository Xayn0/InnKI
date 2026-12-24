"""Ordered provider fallback (Chain of Responsibility).

One chain serves one agent run. The first step tries the routes in order, without those that the
circuit breaker rests. The first route that writes something is pinned for the rest of the run:
Claude's thinking blocks are only valid on the model that wrote them, and switching models halfway
through an answer would mislead the user. A pinned route that is busy is waited for, unless it
already wrote a part of this turn.

Nobody waits long for a model: a route has to show soon that it works, and all routes together have
only so long until one of them writes.
"""

import asyncio
import logging
from collections.abc import AsyncGenerator, Mapping, Sequence
from contextlib import aclosing
from dataclasses import dataclass, replace

from app.llm.base import LLMError, LLMProvider
from app.llm.breaker import CircuitBreaker
from app.llm.catalog import CatalogModel, RouteSpec
from app.llm.types import (
    Message,
    ModelRequest,
    Prompt,
    PromptForm,
    StreamEvent,
    StreamProgress,
    TurnFinished,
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
    # How long a route has for its first word, thought or tool call. Free models that work answer
    # completely within 2 to 8 seconds.
    FIRST_SIGN_S = 10.0
    # The longest silence after that. Claude thinks without sending anything, so it gets longer.
    SILENCE_S = 20.0
    CLAUDE_SILENCE_S = 60.0
    # All routes together, until one of them writes.
    PATIENCE_S = 30.0
    # The pinned route has no replacement, and services with a limit per minute are back by then.
    PINNED_PATIENCE_S = 75.0
    # A model of the user's own account with nothing to fall back on may take its time.
    ONLY_CHOICE_S = 75.0
    # A route is not asked when there is less time left than this to answer in.
    MIN_ATTEMPT_S = 4.0
    # When every candidate failed, the ones that were merely busy are tried again after these
    # pauses, or later if they all ask for more time, as far as the patience allows.
    RETRY_DELAYS_S = (3.0, 12.0)

    def __init__(self, routes: Sequence[Route], breaker: CircuitBreaker | None = None) -> None:
        self.routes = tuple(routes)
        self.pinned: Route | None = None
        self._breaker = breaker or CircuitBreaker()
        self._errors: dict[Route, LLMError] = {}

    @property
    def failures(self) -> list[FailedRoute]:
        """The routes that did not work, each with its latest error."""
        return [FailedRoute(route, error) for route, error in self._errors.items()]

    def use_own_keys_only(self) -> None:
        """Leave out what this server pays for. Only before the run starts."""
        self.routes = tuple(route for route in self.routes if route.uses_own_key)

    async def stream(
        self, prompts: Mapping[PromptForm, Prompt], steps: Sequence[Message] = ()
    ) -> ChainEvents:
        """Stream one model turn. TurnStarted comes once the model writes, and `pinned` is set then.

        `steps` are the messages since the prompt: what the model did in this run and the results.
        Raises NoRouteAvailable when no route starts, and LLMError when the pinned route fails.
        """
        loop = asyncio.get_running_loop()
        candidates = (self.pinned,) if self.pinned else self._ready_routes()
        deadline = loop.time() + self._patience_s
        latest_start = deadline - self.MIN_ATTEMPT_S
        has_output = False
        for delay in (0.0, *self.RETRY_DELAYS_S):
            pause = max(delay, min(map(self._requested_delay, candidates), default=0.0))
            if pause:
                if loop.time() + pause > latest_start:
                    break
                yield Waiting(pause)
                await asyncio.sleep(pause)
            for route in candidates:
                if loop.time() > latest_start:
                    break
                try:
                    async with aclosing(self._attempt(route, prompts, steps, deadline)) as events:
                        async for event in events:
                            has_output = True
                            yield event
                    if not route.uses_own_key:
                        self._breaker.record_success(route.spec)
                    return
                except LLMError as error:
                    logger.warning("%s failed: %s", route.spec.model, error)
                    self._errors[self.pinned or route] = error
                    if not route.uses_own_key:
                        self._breaker.record_failure(route.spec, error)
                    if has_output:
                        raise
            candidates = tuple(
                route
                for route in candidates
                if route in self._errors and self._errors[route].is_transient
            )
            if not candidates:
                break
        if self.pinned:
            raise self._errors[self.pinned]
        raise NoRouteAvailable(self.failures)

    def _ready_routes(self) -> tuple[Route, ...]:
        """The routes worth asking now. Only those on the server's keys are ever left out."""
        ready = self._breaker.ready([route.spec for route in self.routes if not route.uses_own_key])
        return tuple(route for route in self.routes if route.uses_own_key or route.spec in ready)

    async def _attempt(
        self,
        route: Route,
        prompts: Mapping[PromptForm, Prompt],
        steps: Sequence[Message],
        deadline: float,
    ) -> StreamEvents:
        """One try on one route, which is pinned as soon as the model writes.

        Services refuse a request with images or tools for a model that has no use for them, each
        in its own words. So the simpler forms of the request are tried one by one.
        """
        forms = (route.spec.prompt_form, *route.spec.simpler_forms)
        for form in forms:
            try:
                async with aclosing(self._ask(route, form, prompts, steps, deadline)) as events:
                    async for event in events:
                        yield event
                return
            except LLMError as error:
                if self.pinned or error.reason != "rejected" or form == forms[-1]:
                    raise

    async def _ask(
        self,
        route: Route,
        form: PromptForm,
        prompts: Mapping[PromptForm, Prompt],
        steps: Sequence[Message],
        deadline: float,
    ) -> StreamEvents:
        request = _request(route.spec, prompts[form], steps)
        async with aclosing(route.provider.stream(request)) as events:
            event = await self._first_written(events, route, deadline)
            self._errors.pop(route, None)
            self.pinned = replace(
                route, spec=replace(route.spec, prompt_form=form, simpler_forms=())
            )
            yield TurnStarted()
            yield event
            loop = asyncio.get_running_loop()
            while not isinstance(event, TurnFinished):
                event = await _next_event(events, loop.time() + self._silence_s(route))
                if not isinstance(event, StreamProgress):
                    yield event

    async def _first_written(
        self, events: StreamEvents, route: Route, deadline: float
    ) -> StreamEvent:
        """The first thing that the model writes. Raises LLMError when that takes too long.

        Accepting a request is no sign of life: a service may accept it and then stay silent.
        """
        loop = asyncio.get_running_loop()
        # A pinned route and the only one have nobody to make room for.
        has_alternative = not self.pinned and len(self.routes) > 1
        first_sign_s = self.FIRST_SIGN_S if has_alternative else self._silence_s(route)
        until = min(loop.time() + first_sign_s, deadline)
        while True:
            event = await _next_event(events, until)
            if isinstance(event, StreamProgress):
                until = loop.time() + self._silence_s(route)
                # Claude at work is worth waiting for, and so is the only model that the user has.
                # A free model's thoughts may never end.
                if not (route.model.price or self._is_only_choice):
                    until = min(until, deadline)
            elif not isinstance(event, TurnStarted):
                return event

    @property
    def _patience_s(self) -> float:
        if self._is_only_choice:
            return self.ONLY_CHOICE_S
        return self.PINNED_PATIENCE_S if self.pinned else self.PATIENCE_S

    @property
    def _is_only_choice(self) -> bool:
        return len(self.routes) == 1 and self.routes[0].uses_own_key

    def _silence_s(self, route: Route) -> float:
        if self._is_only_choice:
            return self.ONLY_CHOICE_S
        # Only Claude has a price.
        return self.CLAUDE_SILENCE_S if route.model.price else self.SILENCE_S

    def _requested_delay(self, route: Route) -> float:
        error = self._errors.get(route)
        return (error and error.retry_after_s) or 0.0


async def _next_event(events: StreamEvents, until: float) -> StreamEvent:
    """The next event of a provider, which has until the loop's time `until` to send it."""
    # Around one step only: a timeout must not be active while a generator is suspended.
    try:
        async with asyncio.timeout_at(until):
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
