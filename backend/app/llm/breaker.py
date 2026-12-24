"""Remembers which of the server's routes are in trouble (Circuit Breaker).

A route that failed rests for a while, longer while it keeps failing, so that runs start with one
that is likely to answer. One instance serves all runs of the process. It only ever hears of routes
on the server's keys: what happens to one user's key says nothing about anybody else's.
"""

import time
from collections.abc import Callable, Mapping, Sequence

from app.llm.base import FailureReason, LLMError
from app.llm.catalog import Endpoint, RouteSpec

# The first and the longest rest, in seconds. It doubles from one to the other.
RESTS_S: Mapping[FailureReason, tuple[float, float]] = {
    "rate_limited": (30, 600),  # A free pool often has room again within a minute.
    "unavailable": (60, 600),
    "timed_out": (120, 1800),  # Silence costs the user the most.
    "rejected": (60, 1800),  # It may have been that one request.
    "no_credit": (300, 1800),  # The owner can pay or fix a key at any moment.
    "bad_key": (300, 1800),
}
# A service may ask for more time than we are willing to take it at its word for.
LONGEST_REST_S = 3600
# When every route rests, those that are back within this time of the first one are tried with it.
NEARLY_S = 30


class CircuitBreaker:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        # How often each route failed in a row, and until when it rests.
        self._troubles: dict[tuple[Endpoint, str], tuple[int, float]] = {}

    def record_failure(self, route: RouteSpec, error: LLMError) -> None:
        # A request that is too large says nothing about the route.
        if error.status == 413:
            return
        now = self._clock()
        failures, until = self._troubles.get(_key(route), (0, now))
        # Runs that fail at the same time have met the same trouble, so only one of them counts.
        if now >= until:
            failures += 1
        self._troubles[_key(route)] = (failures, max(until, now + _rest_s(error, failures)))

    def record_success(self, route: RouteSpec) -> None:
        self._troubles.pop(_key(route), None)

    def ready(self, routes: Sequence[RouteSpec]) -> list[RouteSpec]:
        """The routes worth asking now, in their order. Never empty unless `routes` is."""
        waits = [self._wait_s(route) for route in routes]
        soonest = min(waits, default=0)
        limit = soonest + NEARLY_S if soonest else 0
        return [route for route, wait in zip(routes, waits, strict=True) if wait <= limit]

    def _wait_s(self, route: RouteSpec) -> float:
        _, until = self._troubles.get(_key(route), (0, 0.0))
        return max(0.0, until - self._clock())


def _key(route: RouteSpec) -> tuple[Endpoint, str]:
    return route.endpoint, route.model


def _rest_s(error: LLMError, failures: int) -> float:
    first, longest = RESTS_S[error.reason]
    backoff = min(longest, first * 2 ** min(failures - 1, 10))
    if not error.retry_after_s:
        return backoff
    asked = min(error.retry_after_s, LONGEST_REST_S)
    return asked if failures == 1 else max(asked, backoff)
