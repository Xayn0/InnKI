import time
from collections.abc import Callable, Mapping, Sequence

from app.llm.base import FailureReason, LLMError
from app.llm.catalog import Endpoint, RouteSpec

RESTS_S: Mapping[FailureReason, tuple[float, float]] = {
    "rate_limited": (30, 600),
    "unavailable": (60, 600),
    "timed_out": (120, 1800),
    "rejected": (60, 1800),
    "no_credit": (300, 1800),
    "bad_key": (300, 1800),
}
LONGEST_REST_S = 3600
NEARLY_S = 30


class CircuitBreaker:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._troubles: dict[tuple[Endpoint, str], tuple[int, float]] = {}

    def record_failure(self, route: RouteSpec, error: LLMError) -> None:
        if error.status == 413:
            return
        now = self._clock()
        failures, until = self._troubles.get(_key(route), (0, now))
        if now >= until:
            failures += 1
        self._troubles[_key(route)] = (failures, max(until, now + _rest_s(error, failures)))

    def record_success(self, route: RouteSpec) -> None:
        self._troubles.pop(_key(route), None)

    def ready(self, routes: Sequence[RouteSpec]) -> list[RouteSpec]:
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
