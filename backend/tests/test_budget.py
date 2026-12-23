"""The daily spending limit on the server's own AI keys."""

from datetime import UTC, datetime

import pytest

from app.llm.base import LLMError
from app.llm.budget import DailyBudget, MeteredProvider, cost_usd
from app.llm.catalog import HAIKU, OPUS, Price
from app.llm.types import (
    ImagePart,
    ModelRequest,
    TextDelta,
    TextPart,
    TokenUsage,
    TurnStarted,
    UserMessage,
)
from tests.fakes import ScriptedProvider, turn

# A scripted turn uses 100 + 10 tokens, so it costs 110 of these dollars. The estimate charged at
# its start is far higher.
PRICE = Price(input=1e6, cache_write=1e6, cache_read=1e6, output=1e6)
REQUEST = ModelRequest("m", 100, None, "system", (UserMessage((TextPart("Hi"),)),), ())


async def play(provider: MeteredProvider) -> None:
    async for _ in provider.stream(REQUEST):
        pass


# -------------------------------------------- Costs ----------------------------------------------


@pytest.mark.parametrize(
    ("price", "usage", "dollars"),
    [
        (OPUS.price, TokenUsage(input_tokens=1000, output_tokens=1000), 0.024),
        (
            OPUS.price,
            TokenUsage(10_000, 0, cache_write_tokens=2_000, cache_read_tokens=7_000),
            0.004 + 0.01 + 0.0014,
        ),
        (HAIKU.price, TokenUsage(100_000, 1_000), 0.0105),
        (HAIKU.price, TokenUsage(200_000, 1_000), 0.1025),
    ],
)
def test_a_turn_costs_what_the_provider_charges(price, usage, dollars):
    assert cost_usd(price, usage) == pytest.approx(dollars)


# -------------------------------------------- Budget ---------------------------------------------


async def test_a_finished_turn_is_charged_at_its_real_cost():
    budget = DailyBudget(limit_usd=220)

    await play(MeteredProvider(ScriptedProvider(turn("a")), PRICE, budget))
    assert not budget.is_spent
    await play(MeteredProvider(ScriptedProvider(turn("b")), PRICE, budget))
    assert budget.is_spent


async def test_a_spent_budget_refuses_new_runs_but_not_the_next_step_of_a_started_one():
    budget = DailyBudget(limit_usd=100)
    started = MeteredProvider(ScriptedProvider(turn("one"), turn("two")), PRICE, budget)
    await play(started)
    untouched = ScriptedProvider(turn("never"))

    with pytest.raises(LLMError) as caught:
        await play(MeteredProvider(untouched, PRICE, budget))
    await play(started)

    assert caught.value.reason == "no_credit"
    assert untouched.requests == []


async def test_a_run_in_progress_already_counts():
    budget = DailyBudget(limit_usd=200)
    events = MeteredProvider(ScriptedProvider(turn("a")), PRICE, budget).stream(REQUEST)

    await anext(events)
    assert budget.is_spent
    async for _ in events:
        pass
    assert not budget.is_spent


async def test_every_image_counts_in_the_estimate():
    async def is_spent_during(images: int) -> bool:
        parts = (ImagePart("image/png", "aW1n"),) * images
        request = ModelRequest("m", 100, None, "system", (UserMessage(parts),), ())
        budget = DailyBudget(limit_usd=14_000)
        events = MeteredProvider(ScriptedProvider(turn("a")), PRICE, budget).stream(request)
        await anext(events)
        await events.aclose()
        return budget.is_spent

    assert not await is_spent_during(images=1)
    assert await is_spent_during(images=6)


async def test_an_interrupted_turn_is_charged_and_a_refused_one_is_not():
    refused = [LLMError("rate_limited", 429)]
    cut_off = [TurnStarted(), TextDelta("half"), LLMError("unavailable")]
    budget = DailyBudget(limit_usd=1)

    with pytest.raises(LLMError):
        await play(MeteredProvider(ScriptedProvider(refused), PRICE, budget))
    assert not budget.is_spent
    with pytest.raises(LLMError):
        await play(MeteredProvider(ScriptedProvider(cut_off), PRICE, budget))
    assert budget.is_spent


async def test_a_turn_the_user_stops_is_charged_and_closed():
    budget = DailyBudget(limit_usd=1)
    provider = ScriptedProvider(turn("a"))
    events = MeteredProvider(provider, PRICE, budget).stream(REQUEST)

    await anext(events)
    await events.aclose()

    assert provider.closed_early
    assert budget.is_spent


def test_the_budget_starts_again_at_midnight_utc():
    now = datetime(2026, 12, 23, 23, 59, tzinfo=UTC)
    budget = DailyBudget(limit_usd=1, now=lambda: now)
    budget.charge(1)
    assert budget.is_spent

    now = datetime(2026, 12, 24, 0, 0, tzinfo=UTC)
    assert not budget.is_spent


def test_a_budget_of_zero_pays_for_nothing():
    assert DailyBudget(limit_usd=0).is_spent
