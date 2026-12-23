"""The interface every AI provider adapter implements (Strategy), and the errors they raise."""

from collections.abc import AsyncGenerator, Mapping
from typing import Literal, Protocol

from app.llm.types import ModelRequest, StreamEvent

FailureReason = Literal[
    "no_credit",  # the account cannot pay for this model
    "bad_key",  # the key was rejected
    "rate_limited",
    "unavailable",  # network trouble or an upstream outage
    "timed_out",  # did not start answering in time
    "rejected",  # the provider refused this request (unknown model, unsupported input, ...)
]


# Nobody waits longer than this for a busy provider.
MAX_RETRY_AFTER_S = 60.0


class LLMError(Exception):
    """A model call failed. `reason` drives fallback and the message shown to the user."""

    def __init__(
        self,
        reason: FailureReason,
        status: int | None = None,
        retry_after_s: float | None = None,
    ) -> None:
        # Provider error texts can quote the prompt, so only the reason and status are kept.
        super().__init__(f"{reason} (status {status})" if status else reason)
        self.reason: FailureReason = reason
        self.status = status
        self.retry_after_s = retry_after_s

    @property
    def is_transient(self) -> bool:
        """Whether the same request may well succeed a few seconds later."""
        is_busy = self.reason in ("rate_limited", "unavailable")
        return is_busy and (self.retry_after_s or 0) <= MAX_RETRY_AFTER_S

    @classmethod
    def from_response(cls, status: int, headers: Mapping[str, str] | None = None) -> "LLMError":
        return cls(_reason_for(status), status, _retry_after(headers or {}))


def _reason_for(status: int) -> FailureReason:
    if status == 402:
        return "no_credit"
    if status in (401, 403):
        return "bad_key"
    if status == 429:
        return "rate_limited"
    # Redirects of a user's own service are not followed.
    if 300 <= status < 500 and status != 408:
        return "rejected"
    return "unavailable"


def _retry_after(headers: Mapping[str, str]) -> float | None:
    try:
        return float(headers["retry-after"])
    except (KeyError, ValueError):
        return None


class LLMProvider(Protocol):
    def stream(self, request: ModelRequest) -> AsyncGenerator[StreamEvent, None]:
        """Yield TurnStarted, then deltas, then TurnFinished. Raise LLMError on failure.

        A stream that ends without saying why counts as a failure: its answer may be cut off.
        Closing the iterator early must abort the upstream request.
        """
        ...
