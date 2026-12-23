"""Keeps what this server spends on its own AI keys within a daily limit.

Only paid routes on the server's keys are counted. Users who bring their own key pay for themselves,
and free models cost nothing.
"""

from collections.abc import AsyncGenerator, Callable, Iterable
from contextlib import aclosing
from datetime import UTC, datetime

from app.llm.base import LLMError, LLMProvider
from app.llm.catalog import LONG_PROMPT_TOKENS, Price
from app.llm.types import (
    ImagePart,
    ModelRequest,
    StreamEvent,
    TextPart,
    TokenUsage,
    ToolResultsMessage,
    TurnFinished,
    UserMessage,
)

# For estimates: the system prompt with the tools, and one snapshot of the size the app sends.
PROMPT_TOKENS = 7_000
TOKENS_PER_IMAGE = 2_500


class DailyBudget:
    """Money spent since midnight UTC. Kept in memory, so a restart sets it back to zero."""

    def __init__(self, limit_usd: float, now: Callable[[], datetime] | None = None) -> None:
        self._limit_usd = limit_usd
        self._now = now or (lambda: datetime.now(UTC))
        self._day = self._now().date()
        self._spent_usd = 0.0

    @property
    def is_spent(self) -> bool:
        self._start_new_day()
        return self._spent_usd >= self._limit_usd

    def charge(self, amount_usd: float) -> None:
        """Add an amount. A negative one gives back what an estimate was too high by."""
        self._start_new_day()
        self._spent_usd = max(0.0, self._spent_usd + amount_usd)

    def _start_new_day(self) -> None:
        today = self._now().date()
        if today != self._day:
            self._day, self._spent_usd = today, 0.0


class MeteredProvider:
    """Charges the calls of another provider to the budget. Serves one run.

    A run that started is never cut off for money, so a day can end slightly above the limit.
    """

    def __init__(self, provider: LLMProvider, price: Price, budget: DailyBudget) -> None:
        self._provider = provider
        self._price = price
        self._budget = budget
        self._is_admitted = False
        self.spent_usd = 0.0

    async def stream(self, request: ModelRequest) -> AsyncGenerator[StreamEvent, None]:
        if not self._is_admitted and self._budget.is_spent:
            raise LLMError("no_credit")
        self._is_admitted = True

        # The real cost is known only at the end. Charging an estimate first lets runs that start
        # at the same time see each other, and still counts a turn that the user interrupts.
        estimate = cost_usd(self._price, _typical_usage(request))
        self._charge(estimate)
        was_accepted = False
        try:
            async with aclosing(self._provider.stream(request)) as events:
                async for event in events:
                    was_accepted = True
                    if isinstance(event, TurnFinished):
                        self._charge(cost_usd(self._price, event.usage) - estimate)
                    yield event
        except LLMError:
            if not was_accepted:
                self._charge(-estimate)
            raise

    def _charge(self, amount_usd: float) -> None:
        self._budget.charge(amount_usd)
        self.spent_usd += amount_usd


def spent_on(providers: Iterable[LLMProvider]) -> float:
    """What the calls to these providers cost this server so far, in US dollars."""
    metered = [provider for provider in providers if isinstance(provider, MeteredProvider)]
    return sum(provider.spent_usd for provider in metered)


def cost_usd(price: Price, usage: TokenUsage) -> float:
    uncached = usage.input_tokens - usage.cache_write_tokens - usage.cache_read_tokens
    cost = (
        uncached * price.input
        + usage.cache_write_tokens * price.cache_write
        + usage.cache_read_tokens * price.cache_read
        + usage.output_tokens * price.output
    ) / 1_000_000
    return cost * price.long_prompt_factor if usage.input_tokens > LONG_PROMPT_TOKENS else cost


def _typical_usage(request: ModelRequest) -> TokenUsage:
    """A rough guess: the system prompt and tools, the images, and the text of the conversation."""
    characters = images = 0
    for message in request.messages:
        match message:
            case UserMessage(parts):
                images += sum(isinstance(part, ImagePart) for part in parts)
                characters += sum(len(part.text) for part in parts if isinstance(part, TextPart))
            case ToolResultsMessage(results):
                characters += sum(len(result.content) for result in results)
    return TokenUsage(
        input_tokens=PROMPT_TOKENS + images * TOKENS_PER_IMAGE + characters // 3,
        output_tokens=2_000,
    )
