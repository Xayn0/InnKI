import math
import time
from collections.abc import Callable
from dataclasses import dataclass

from app.core.errors import RateLimited, describe_seconds


@dataclass
class _Bucket:
    tokens: float
    updated_at: float


class RateLimiter:
    MAX_TRACKED_KEYS = 10_000

    def __init__(
        self, *, burst: int, per_hour: float, clock: Callable[[], float] = time.monotonic
    ) -> None:
        self._burst = burst
        self._per_second = per_hour / 3600
        self._clock = clock
        self._buckets: dict[str, _Bucket] = {}

    def check(self, key: str) -> None:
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
                f"Too many requests. Try again in {describe_seconds(retry_after_s)}.", retry_after_s
            )
        bucket.tokens -= 1

    def _tokens_at(self, bucket: _Bucket, now: float) -> float:
        elapsed = now - bucket.updated_at
        return min(self._burst, bucket.tokens + elapsed * self._per_second)

    def _drop_full_buckets(self, now: float) -> None:
        if len(self._buckets) < self.MAX_TRACKED_KEYS:
            return
        self._buckets = {
            key: bucket
            for key, bucket in self._buckets.items()
            if self._tokens_at(bucket, now) < self._burst
        }
