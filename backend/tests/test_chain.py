"""Provider fallback, and which routes a caller gets."""

import pytest

from app.core.errors import InvalidRequest
from app.llm.base import LLMError
from app.llm.chain import FallbackChain, NoRouteAvailable
from app.llm.gateway import ModelGateway
from app.llm.types import TextDelta, TurnStarted, Waiting
from tests.fakes import ScriptedProvider, chain_of, turn


async def answer(chain: FallbackChain) -> str:
    events = chain.stream("system", [], [])
    return "".join([event.text async for event in events if isinstance(event, TextDelta)])


@pytest.mark.parametrize(
    "error",
    [
        LLMError("no_credit", 402),
        LLMError("bad_key", 401),
        LLMError("rate_limited", 429),
        LLMError("unavailable", 503),
        LLMError("rejected", 404),
    ],
)
async def test_any_failure_before_the_answer_moves_on_to_the_next_route(error):
    chain = chain_of(ScriptedProvider([error]), ScriptedProvider(turn("from the second")))

    assert await answer(chain) == "from the second"
    assert chain.pinned.model.id == "model-1"
    assert [failure.error for failure in chain.failures] == [error]


async def test_a_provider_that_does_not_answer_in_time_is_skipped(monkeypatch):
    monkeypatch.setattr(FallbackChain, "START_TIMEOUT_S", 0.01)

    class Silent(ScriptedProvider):
        async def stream(self, request):
            import asyncio

            await asyncio.sleep(10)
            yield TurnStarted()

    assert await answer(chain_of(Silent(), ScriptedProvider(turn("in time")))) == "in time"


async def test_later_steps_stay_on_the_route_that_answered_first():
    first = ScriptedProvider([LLMError("no_credit", 402)], turn("must not be used"))
    second = ScriptedProvider(turn("one"), turn("two"))
    chain = chain_of(first, second)

    assert [await answer(chain), await answer(chain)] == ["one", "two"]
    assert len(first.requests) == 1


async def test_when_all_are_busy_the_routes_that_may_recover_are_tried_again():
    broke = ScriptedProvider([LLMError("no_credit", 402)])
    busy = ScriptedProvider([LLMError("rate_limited", 429)], turn("finally"))

    assert await answer(chain_of(broke, busy)) == "finally"
    assert len(broke.requests) == 1


async def test_a_busy_provider_gets_the_time_it_asks_for_and_the_wait_is_announced(monkeypatch):
    pauses = []

    async def sleep(seconds):
        pauses.append(seconds)

    monkeypatch.setattr("app.llm.chain.asyncio.sleep", sleep)
    limited = LLMError("rate_limited", 429, retry_after_s=40)
    chain = chain_of(ScriptedProvider([limited], turn("one"), turn("two")))

    events = [event async for event in chain.stream("system", [], [])]

    assert events[:2] == [Waiting(40), TurnStarted()]
    assert await answer(chain) == "two"
    assert pauses == [40]


async def test_a_pinned_route_is_retried_through_a_short_rate_limit():
    limited = LLMError("rate_limited", 429, retry_after_s=0.001)
    provider = ScriptedProvider(turn("one"), [limited], turn("two"))
    chain = chain_of(provider)

    assert [await answer(chain), await answer(chain)] == ["one", "two"]


@pytest.mark.parametrize(
    "error", [LLMError("no_credit", 402), LLMError("rate_limited", 429, retry_after_s=3600)]
)
async def test_a_pinned_route_gives_up_when_waiting_will_not_help(error):
    provider = ScriptedProvider(turn("one"), [error], turn("too late"))
    chain = chain_of(provider)
    await answer(chain)

    with pytest.raises(LLMError):
        await answer(chain)
    assert len(provider.requests) == 2


async def test_an_error_after_streaming_began_is_not_hidden_by_another_model():
    broken = [TurnStarted(), TextDelta("half"), LLMError("unavailable")]
    backup = ScriptedProvider(turn("other"))

    with pytest.raises(LLMError):
        await answer(chain_of(ScriptedProvider(broken), backup))
    assert backup.requests == []


async def test_a_route_that_fails_before_writing_anything_is_asked_again():
    """Claude reports overload inside a stream that has already started."""
    overloaded = [TurnStarted(), LLMError("unavailable", 529)]
    provider = ScriptedProvider(overloaded, turn("one"))
    backup = ScriptedProvider(turn("other"))

    assert await answer(chain_of(provider, backup)) == "one"
    assert backup.requests == []


async def test_all_failures_are_reported_when_nothing_works():
    providers = [ScriptedProvider([LLMError("no_credit", 402)]) for _ in range(2)]

    with pytest.raises(NoRouteAvailable) as caught:
        await answer(chain_of(*providers))
    assert len(caught.value.failures) == 2


# ------------------------------------------ Gateway ----------------------------------------------


def routes_of(chain: FallbackChain) -> list[tuple[str, bool]]:
    return [(route.spec.model, route.uses_own_key) for route in chain.routes]


def test_auto_prefers_opus_at_low_effort_then_haiku_then_free_models():
    gateway = ModelGateway({"anthropic": "a", "openrouter": "o", "groq": "g"})

    routes = gateway.open_chain("auto", {}).routes

    assert [route.model.id for route in routes] == [
        "claude-opus-5-6",
        "claude-opus-5-6",
        "claude-haiku-5-5",
        "claude-haiku-5-5",
        *["free"] * 4,
    ]
    assert {route.spec.effort for route in routes[:2]} == {"low"}


def test_accounts_without_a_key_are_left_out():
    routes = routes_of(ModelGateway({"openrouter": "o"}).open_chain("claude-opus-5-6", {}))

    assert routes == [("anthropic/claude-opus-5.6", False)]


def test_the_callers_own_key_is_tried_before_the_servers():
    gateway = ModelGateway({"openrouter": "server"})

    routes = routes_of(gateway.open_chain("claude-opus-5-6", {"anthropic": "mine"}))

    assert routes == [("claude-opus-5-6", True), ("anthropic/claude-opus-5.6", False)]


def test_an_explicit_choice_never_becomes_another_model():
    chain = ModelGateway({"openrouter": "o", "groq": "g"}).open_chain("claude-haiku-5-5", {})

    assert {route.model.id for route in chain.routes} == {"claude-haiku-5-5"}


def test_an_unknown_model_is_an_invalid_request():
    with pytest.raises(InvalidRequest):
        ModelGateway({}).open_chain("gpt-2", {})
