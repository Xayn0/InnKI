import asyncio
import logging
from collections.abc import AsyncGenerator, Mapping, Sequence
from contextlib import aclosing
from dataclasses import dataclass, replace

from app.llm.base import LLMError, LLMProvider
from app.llm.breaker import CircuitBreaker
from app.llm.catalog import FREE, CatalogModel, RouteSpec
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
    model: CatalogModel
    spec: RouteSpec
    provider: LLMProvider
    uses_own_key: bool


@dataclass(frozen=True)
class FailedRoute:
    route: Route
    error: LLMError


class NoRouteAvailable(Exception):
    def __init__(self, failures: Sequence[FailedRoute]) -> None:
        super().__init__(f"{len(failures)} routes failed")
        self.failures = tuple(failures)


class FallbackChain:
    FIRST_SIGN_S = 20.0
    SILENCE_S = 45.0
    CLAUDE_SILENCE_S = 60.0
    PATIENCE_S = 30.0
    PINNED_PATIENCE_S = 75.0
    ONLY_CHOICE_S = 75.0
    TURN_CAP_S = 120.0
    MIN_ATTEMPT_S = 4.0
    RETRY_DELAYS_S = (3.0, 12.0)

    def __init__(self, routes: Sequence[Route], breaker: CircuitBreaker | None = None) -> None:
        self.routes = tuple(routes)
        self.pinned: Route | None = None
        self._breaker = breaker or CircuitBreaker()
        self._errors: dict[Route, LLMError] = {}

    @property
    def failures(self) -> list[FailedRoute]:
        return [FailedRoute(route, error) for route, error in self._errors.items()]

    def use_own_keys_only(self) -> None:
        self.routes = tuple(route for route in self.routes if route.uses_own_key)

    async def stream(
        self,
        prompts: Mapping[PromptForm, Prompt],
        steps: Sequence[Message] = (),
        *,
        turn_cap_s: float | None = None,
    ) -> ChainEvents:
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
            to_try = list(candidates)
            seen = set(to_try)
            index = 0
            while index < len(to_try):
                route = to_try[index]
                index += 1
                if loop.time() > latest_start:
                    break
                try:
                    async with aclosing(
                        self._attempt(route, prompts, steps, deadline, turn_cap_s=turn_cap_s)
                    ) as events:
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
                    if (
                        self.pinned is not None
                        and self._can_failover_pinned(self.pinned)
                        and error.reason in ("rate_limited", "unavailable")
                    ):
                        self.pinned = None
                        for alt in self._ready_routes():
                            if alt not in seen:
                                seen.add(alt)
                                to_try.append(alt)
            candidates = tuple(
                route
                for route in to_try
                if route in self._errors and self._errors[route].is_transient
            )
            if not candidates:
                break
        if self.pinned:
            raise self._errors[self.pinned]
        raise NoRouteAvailable(self.failures)

    def _can_failover_pinned(self, route: Route) -> bool:
        return route.model.id == FREE.id and not route.uses_own_key and len(self.routes) > 1

    def _ready_routes(self) -> tuple[Route, ...]:
        ready = self._breaker.ready([route.spec for route in self.routes if not route.uses_own_key])
        return tuple(route for route in self.routes if route.uses_own_key or route.spec in ready)

    async def _attempt(
        self,
        route: Route,
        prompts: Mapping[PromptForm, Prompt],
        steps: Sequence[Message],
        deadline: float,
        *,
        turn_cap_s: float | None = None,
    ) -> StreamEvents:
        forms = (route.spec.prompt_form, *route.spec.simpler_forms)
        for form in forms:
            try:
                async with aclosing(
                    self._ask(route, form, prompts, steps, deadline, turn_cap_s=turn_cap_s)
                ) as events:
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
        *,
        turn_cap_s: float | None = None,
    ) -> StreamEvents:
        loop = asyncio.get_running_loop()
        cap = self.TURN_CAP_S if turn_cap_s is None else turn_cap_s
        turn_cap = loop.time() + cap
        request = _request(route.spec, prompts[form], steps)
        async with aclosing(route.provider.stream(request)) as events:
            event = await self._first_written(events, route, min(deadline, turn_cap))
            self._errors.pop(route, None)
            self.pinned = replace(
                route, spec=replace(route.spec, prompt_form=form, simpler_forms=())
            )
            yield TurnStarted()
            yield event
            while not isinstance(event, TurnFinished):
                until = min(loop.time() + self._silence_s(route), turn_cap)
                event = await _next_event(events, until)
                if not isinstance(event, StreamProgress):
                    yield event

    async def _first_written(
        self, events: StreamEvents, route: Route, deadline: float
    ) -> StreamEvent:
        loop = asyncio.get_running_loop()
        has_alternative = not self.pinned and len(self.routes) > 1
        first_sign_s = self.FIRST_SIGN_S if has_alternative else self._silence_s(route)
        until = min(loop.time() + first_sign_s, deadline)
        while True:
            event = await _next_event(events, until)
            if isinstance(event, StreamProgress):
                until = loop.time() + self._silence_s(route)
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
        return len(self.routes) == 1

    def _silence_s(self, route: Route) -> float:
        if self._is_only_choice:
            return self.ONLY_CHOICE_S
        return self.CLAUDE_SILENCE_S if route.model.price else self.SILENCE_S

    def _requested_delay(self, route: Route) -> float:
        error = self._errors.get(route)
        return (error and error.retry_after_s) or 0.0


async def _next_event(events: StreamEvents, until: float) -> StreamEvent:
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
        json_mode=prompt.json_mode,
    )
