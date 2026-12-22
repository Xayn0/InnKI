"""In-memory token-bucket rate limiting.

Counters live in this process, which matches the single-instance deployment. With several
instances each would allow the full rate; move the buckets to a shared store at that point.
"""

import math
import time
from collections.abc import Callable
from dataclasses import dataclass

from app.core.errors import RateLimited


@dataclass
class _Bucket:
    tokens: float
    updated_at: float


class RateLimiter:
    """Allows `burst` calls at once per key, refilled continuously at `per_hour`."""

    MAX_TRACKED_KEYS = 10_000

    def __init__(
        self, *, burst: int, per_hour: float, clock: Callable[[], float] = time.monotonic
    ) -> None:
        self._burst = burst
        self._per_second = per_hour / 3600
        self._clock = clock
        self._buckets: dict[str, _Bucket] = {}

    def check(self, key: str) -> None:
        """Take one token for `key`, or raise RateLimited with the time until the next one."""
        now = self._clock()
        bucket = self._buckets.get(key)
        if bucket is None:
            self._drop_full_buckets(now)
            bucket = self._buckets[key] = _Bucket(tokens=self._burst, updated_at=now)

        bucket.tokens = self._tokens_at(bucket, now)
        bucket.updated_at = now
        if bucket.tokens < 1:
            retry_after_s = math.ceil((1 - bucket.tokens) / self._per_second)
            raise RateLimited(
                f"Too many requests. Try again in {_describe(retry_after_s)}.", retry_after_s
            )
        bucket.tokens -= 1

    def _tokens_at(self, bucket: _Bucket, now: float) -> float:
        elapsed = now - bucket.updated_at
        return min(self._burst, bucket.tokens + elapsed * self._per_second)

    def _drop_full_buckets(self, now: float) -> None:
        """Bound memory. A full bucket behaves exactly like one we have never seen."""
        if len(self._buckets) < self.MAX_TRACKED_KEYS:
            return
        self._buckets = {
            key: bucket
            for key, bucket in self._buckets.items()
            if self._tokens_at(bucket, now) < self._burst
        }


def _describe(seconds: int) -> str:
    if seconds < 90:
        return f"{seconds} seconds"
    return f"{math.ceil(seconds / 60)} minutes"
