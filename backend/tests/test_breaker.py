"""Which routes rest after a failure, and for how long. Time is a number that the test moves."""

import pytest

from app.llm.base import LLMError
from app.llm.breaker import CircuitBreaker
from app.llm.catalog import RouteSpec

FIRST = RouteSpec("openrouter", "first")
SECOND = RouteSpec("openrouter", "second")
BUSY = LLMError("rate_limited", 429)


class Clock:
    now = 1000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def breaker(clock: Clock) -> CircuitBreaker:
    return CircuitBreaker(clock)


def rest_of(breaker: CircuitBreaker, clock: Clock, error: LLMError) -> float:
    """Let FIRST fail, and count the seconds until it is asked again."""
    breaker.record_failure(FIRST, error)
    start = clock.now
    while FIRST not in breaker.ready([FIRST, SECOND]):
        clock.now += 1
    return clock.now - start


def test_a_failed_route_is_left_out_until_it_has_rested(breaker, clock):
    breaker.record_failure(FIRST, BUSY)

    assert breaker.ready([FIRST, SECOND]) == [SECOND]
    clock.now += 30
    assert breaker.ready([FIRST, SECOND]) == [FIRST, SECOND]


@pytest.mark.parametrize(
    ("reason", "seconds"),
    [
        ("rate_limited", 30),
        ("unavailable", 60),
        ("rejected", 60),
        ("timed_out", 120),
        ("no_credit", 300),
        ("bad_key", 300),
    ],
)
def test_each_trouble_has_its_own_rest(breaker, clock, reason, seconds):
    assert rest_of(breaker, clock, LLMError(reason)) == seconds


def test_a_route_that_keeps_failing_rests_longer_up_to_a_limit(breaker, clock):
    rests = [rest_of(breaker, clock, BUSY) for _ in range(7)]

    assert rests == [30, 60, 120, 240, 480, 600, 600]


def test_weeks_of_failing_do_not_overflow(breaker, clock):
    for _ in range(2000):
        clock.now += 10_000
        breaker.record_failure(FIRST, BUSY)

    assert breaker.ready([FIRST, SECOND]) == [SECOND]


def test_the_time_a_service_asks_for_is_respected(breaker, clock):
    assert rest_of(breaker, clock, LLMError("rate_limited", 429, retry_after_s=5)) == 5
    # Asking again for so little does not help a route that failed twice.
    assert rest_of(breaker, clock, LLMError("rate_limited", 429, retry_after_s=5)) == 60
    assert rest_of(breaker, clock, LLMError("rate_limited", 429, retry_after_s=900)) == 900
    assert rest_of(breaker, clock, LLMError("rate_limited", 429, retry_after_s=86_400)) == 3600


def test_runs_that_fail_together_count_as_one_failure(breaker, clock):
    for _ in range(5):
        breaker.record_failure(FIRST, BUSY)

    clock.now += 30
    assert rest_of(breaker, clock, BUSY) == 60


def test_success_ends_the_memory_of_a_route(breaker, clock):
    breaker.record_failure(FIRST, BUSY)
    clock.now += 30
    breaker.record_success(FIRST)

    assert rest_of(breaker, clock, BUSY) == 30


def test_a_request_that_is_too_large_does_not_rest_the_route(breaker):
    breaker.record_failure(FIRST, LLMError("rejected", 413))

    assert breaker.ready([FIRST, SECOND]) == [FIRST, SECOND]


def test_when_all_rest_those_that_are_back_first_are_tried(breaker):
    third = RouteSpec("groq", "third")
    breaker.record_failure(FIRST, LLMError("no_credit", 402))
    breaker.record_failure(SECOND, LLMError("unavailable", 503))
    breaker.record_failure(third, BUSY)

    assert breaker.ready([FIRST, SECOND, third]) == [SECOND, third]
    assert breaker.ready([FIRST]) == [FIRST]
    assert breaker.ready([]) == []
