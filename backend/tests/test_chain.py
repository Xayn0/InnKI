import asyncio

import pytest

from app.core.config import Settings
from app.core.errors import InvalidRequest, ModelNotSetUp
from app.llm.accounts import AccountKey
from app.llm.base import LLMError
from app.llm.breaker import CircuitBreaker
from app.llm.budget import DailyBudget
from app.llm.catalog import FREE_MODELS, MODELS
from app.llm.chain import FallbackChain, NoRouteAvailable
from app.llm.gateway import ModelGateway
from app.llm.types import StreamProgress, TextDelta, TurnStarted, Waiting
from app.main import server_keys
from tests.fakes import ScriptedProvider, chain_of, prompts, turn


async def answer(chain: FallbackChain) -> str:
    events = chain.stream(prompts())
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


class Slow(ScriptedProvider):
    def __init__(self, *pauses: float, answer: str = "", silence: float = 10) -> None:
        super().__init__()
        self._pauses, self._answer, self._silence = pauses, answer, silence

    async def stream(self, request):
        self.requests.append(request)
        yield TurnStarted()
        for pause in self._pauses:
            await asyncio.sleep(pause)
            yield StreamProgress()
        await asyncio.sleep(self._silence)
        for event in turn(self._answer)[1:]:
            yield event


@pytest.fixture
def short_limits(monkeypatch):
    for name in ("FIRST_SIGN_S", "SILENCE_S", "PATIENCE_S", "CLAUDE_SILENCE_S", "ONLY_CHOICE_S"):
        monkeypatch.setattr(FallbackChain, name, getattr(FallbackChain, name) / 100)
    monkeypatch.setattr(FallbackChain, "MIN_ATTEMPT_S", 0.0)


async def test_a_provider_that_accepts_and_stays_silent_is_skipped(short_limits):
    chain = chain_of(Slow(), ScriptedProvider(turn("in time")))

    events = [event async for event in chain.stream(prompts())]

    assert events[:2] == [TurnStarted(), TextDelta("in time")]
    assert chain.pinned.model.id == "model-1"
    assert [failure.error.reason for failure in chain.failures] == ["timed_out"]


async def test_signs_of_life_buy_time(short_limits):
    thinking = Slow(0.06, 0.08, 0.08, answer="thought through", silence=0)

    assert await answer(chain_of(thinking, ScriptedProvider(turn("too soon")))) == (
        "thought through"
    )


async def test_a_model_that_only_thinks_is_left_once_the_patience_is_over(short_limits):
    endless = Slow(*[0.05] * 100, answer="too late")

    with pytest.raises(NoRouteAvailable) as caught:
        await answer(chain_of(endless, ScriptedProvider(turn("never reached"))))

    assert [failure.error.reason for failure in caught.value.failures] == ["timed_out"]


async def test_a_turn_that_stalls_halfway_fails(short_limits):
    class Stalls(ScriptedProvider):
        async def stream(self, request):
            yield TurnStarted()
            yield TextDelta("half")
            await asyncio.sleep(10)

    backup = ScriptedProvider(turn("other"))

    with pytest.raises(LLMError) as caught:
        await answer(chain_of(Stalls(), backup))
    assert caught.value.reason == "timed_out"
    assert backup.requests == []


async def test_the_only_model_of_a_users_own_account_gets_more_time(short_limits):
    slow = Slow(answer="slowly", silence=0.5)

    assert await answer(chain_of(slow, own_key=True)) == "slowly"


async def test_the_only_model_of_a_users_own_account_may_think_for_long(short_limits):
    thinking = Slow(*[0.1] * 10, answer="deep thought", silence=0)

    assert await answer(chain_of(thinking, own_key=True)) == "deep thought"


async def test_a_single_server_key_model_gets_only_choice_patience(short_limits):
    slow = Slow(answer="slowly", silence=0.5)
    assert await answer(chain_of(slow, own_key=False)) == "slowly"

    thinking = Slow(*[0.1] * 10, answer="deep thought", silence=0)
    assert await answer(chain_of(thinking, own_key=False)) == "deep thought"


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
    limited = LLMError("rate_limited", 429, retry_after_s=20)
    chain = chain_of(ScriptedProvider([limited], turn("one"), turn("two")))

    events = [event async for event in chain.stream(prompts())]

    assert events[:2] == [Waiting(20), TurnStarted()]
    assert await answer(chain) == "two"
    assert pauses == [20]


async def test_nobody_is_made_to_wait_longer_than_the_patience():
    limited = LLMError("rate_limited", 429, retry_after_s=80)
    provider = ScriptedProvider([limited], turn("too late"))

    with pytest.raises(NoRouteAvailable):
        await answer(chain_of(provider))
    assert len(provider.requests) == 1

    short_limit = LLMError("rate_limited", 429, retry_after_s=40)
    first = ScriptedProvider([short_limit], turn("too late"))
    second = ScriptedProvider([short_limit], turn("too late"))

    with pytest.raises(NoRouteAvailable):
        await answer(chain_of(first, second))
    assert len(first.requests) == 1
    assert len(second.requests) == 1


async def test_a_pinned_route_is_retried_through_a_short_rate_limit():
    limited = LLMError("rate_limited", 429, retry_after_s=0.001)
    provider = ScriptedProvider(turn("one"), [limited], turn("two"))
    chain = chain_of(provider)

    assert [await answer(chain), await answer(chain)] == ["one", "two"]


async def test_an_answer_that_has_begun_waits_for_a_limit_per_minute(monkeypatch):
    pauses = []

    async def sleep(seconds):
        pauses.append(seconds)

    monkeypatch.setattr("app.llm.chain.asyncio.sleep", sleep)
    limited = LLMError("rate_limited", 429, retry_after_s=59)
    chain = chain_of(ScriptedProvider(turn("one"), [limited], turn("two")))

    assert [await answer(chain), await answer(chain)] == ["one", "two"]
    assert pauses == [59]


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


async def test_a_route_that_fails_before_writing_anything_makes_room_for_the_next():
    overloaded = [TurnStarted(), LLMError("unavailable", 529)]
    provider = ScriptedProvider(overloaded, turn("one"))

    assert await answer(chain_of(provider, ScriptedProvider(turn("other")))) == "other"


async def test_the_only_route_is_asked_again_when_it_fails_before_writing():
    overloaded = [TurnStarted(), LLMError("unavailable", 529)]

    assert await answer(chain_of(ScriptedProvider(overloaded, turn("one")))) == "one"


def chains_sharing_a_breaker(
    *providers: ScriptedProvider, own_key: bool = False
) -> list[FallbackChain]:
    breaker = CircuitBreaker()
    routes = chain_of(*providers, own_key=own_key).routes
    return [FallbackChain(routes, breaker) for _ in range(2)]


async def test_the_next_run_starts_with_what_worked():
    full = ScriptedProvider([LLMError("rate_limited", 429)])
    working = ScriptedProvider(turn("one"), turn("two"))
    first, second = chains_sharing_a_breaker(full, working)

    assert [await answer(first), await answer(second)] == ["one", "two"]
    assert len(full.requests) == 1


async def test_trouble_with_a_users_own_key_is_not_remembered():
    broke = ScriptedProvider(*[[LLMError("no_credit", 402)]] * 2)
    shared = ScriptedProvider(turn("one"), turn("two"))
    first, second = chains_sharing_a_breaker(broke, shared, own_key=True)

    assert [await answer(first), await answer(second)] == ["one", "two"]
    assert len(broke.requests) == 2


async def test_when_every_route_rests_one_is_tried_anyway():
    provider = ScriptedProvider([LLMError("no_credit", 402)], turn("paid again"))
    first, second = chains_sharing_a_breaker(provider)
    with pytest.raises(NoRouteAvailable):
        await answer(first)

    assert await answer(second) == "paid again"


async def test_all_failures_are_reported_when_nothing_works():
    providers = [ScriptedProvider([LLMError("no_credit", 402)]) for _ in range(2)]

    with pytest.raises(NoRouteAvailable) as caught:
        await answer(chain_of(*providers))
    assert len(caught.value.failures) == 2


MINE = AccountKey("mine")


def gateway_with(**server_keys: str) -> ModelGateway:
    keys = {account: AccountKey(key) for account, key in server_keys.items()}
    return ModelGateway(keys, DailyBudget(limit_usd=1))


def routes_of(chain: FallbackChain) -> list[tuple[str, bool]]:
    return [(route.spec.model, route.uses_own_key) for route in chain.routes]


def test_auto_is_always_free_only():
    keys = server_keys(
        Settings(
            _env_file=None,
            anthropic_api_key="a",
            openrouter_api_key="o",
            requesty_api_key="r",
            zai_api_key="z",
            google_api_key="go",
            cloudflare_account_id="id",
            cloudflare_api_token="c",
        )
    )
    gateway = ModelGateway(keys, DailyBudget(limit_usd=1))

    routes = gateway.open_chain("auto", {"anthropic": MINE, "openrouter": MINE}).routes

    assert all(route.model.id == "free" and route.model.price is None for route in routes)
    assert [route.spec.account for route in routes] == [
        "google",
        "google",
        "requesty",
        "openrouter",
    ]


def test_cloudflare_is_left_out_without_both_of_its_values():
    settings = Settings(_env_file=None, cloudflare_api_token="c")

    assert server_keys(settings) == {}


def test_accounts_without_a_key_are_left_out():
    chain = gateway_with(openrouter="o").open_chain("auto", {})

    assert routes_of(chain) == [("particle-ai/particle-1:free", False)]


def test_a_chosen_paid_model_prefers_user_key_then_server_key():
    gateway = gateway_with(anthropic="server", openrouter="server")

    with_user = gateway.open_chain("claude-opus-5-6", {"anthropic": MINE})
    assert routes_of(with_user) == [
        ("claude-opus-5-6", True),
        ("claude-opus-5-6", False),
        ("anthropic/claude-opus-5.6", False),
    ]

    without_user = gateway.open_chain("claude-opus-5-6", {})
    assert routes_of(without_user) == [
        ("claude-opus-5-6", False),
        ("anthropic/claude-opus-5.6", False),
    ]


def test_server_openrouter_key_unlocks_paid_models_and_free_models():
    gateway = gateway_with(openrouter="server")

    def available(user_keys: dict[str, AccountKey]) -> list[str]:
        return [m.id for m in MODELS if gateway.is_available(m, user_keys)]

    openrouter_free = [m.id for m in FREE_MODELS if m.routes[0].endpoint == "openrouter"]
    paid = [m.id for m in MODELS if m.price]
    assert available({}) == [*paid, "free", *openrouter_free]
    assert gateway.service_for(MODELS[0], {}) == "OpenRouter"
    assert gateway.service_for(MODELS[0], {"anthropic": MINE}) == "Anthropic"


def test_every_free_model_can_be_chosen_by_name_and_runs_nowhere_else():
    services = {model.routes[0].account for model in FREE_MODELS}
    gateway = gateway_with(**dict.fromkeys(services, "server"))

    for model in FREE_MODELS:
        [route] = gateway.open_chain(model.id, {}).routes
        assert (route.model, route.uses_own_key) == (model, False)
    assert len({model.id for model in MODELS}) == len(MODELS)


def test_a_free_model_whose_key_is_missing_says_so():
    gateway = gateway_with(requesty="server")

    with pytest.raises(ModelNotSetUp) as caught:
        gateway.open_chain("free-google-gemini-3.5-flash-lite", {})

    assert caught.value.message.startswith("Gemini 3.5 Flash-Lite is not set up yet")
    assert "no key for Google" in caught.value.message
    assert gateway.open_chain("free-requesty-gemma-4-31b", {}).routes


async def test_auto_never_touches_budget_even_at_zero(monkeypatch):
    free = ScriptedProvider(turn("from a free model"))
    monkeypatch.setattr(ModelGateway, "_adapter", lambda *_: free)
    gateway = ModelGateway({"openrouter": AccountKey("server")}, DailyBudget(limit_usd=0))

    chain = gateway.open_chain("auto", {})

    assert await answer(chain) == "from a free model"
    assert chain.pinned.model.id == "free"
    assert len(free.requests) == 1


async def test_paid_model_on_server_key_respects_budget_but_user_key_does_not(monkeypatch):
    monkeypatch.setattr(ModelGateway, "_adapter", lambda *_: ScriptedProvider(turn("mine")))
    gateway = ModelGateway({"openrouter": AccountKey("server")}, DailyBudget(limit_usd=0))

    with pytest.raises(NoRouteAvailable):
        await answer(gateway.open_chain("claude-opus-5-6", {}))

    chain = gateway.open_chain("claude-opus-5-6", {"openrouter": MINE})
    assert await answer(chain) == "mine"


def test_an_unknown_model_is_an_invalid_request():
    with pytest.raises(InvalidRequest):
        gateway_with().open_chain("gpt-2", {})


async def test_pinned_free_route_fails_over_on_step_gt_zero_before_output():
    from app.llm.catalog import FREE, GOOGLE_FLASH_LITE_35, REQUESTY_GEMMA
    from app.llm.chain import Route

    first_provider = ScriptedProvider(turn("step 1"), [LLMError("rate_limited", 429)])
    second_provider = ScriptedProvider(turn("step 2 from backup"))
    routes = [
        Route(FREE, GOOGLE_FLASH_LITE_35.routes[0], first_provider, uses_own_key=False),
        Route(FREE, REQUESTY_GEMMA.routes[0], second_provider, uses_own_key=False),
    ]
    chain = FallbackChain(routes)

    assert await answer(chain) == "step 1"
    assert chain.pinned.spec.model == GOOGLE_FLASH_LITE_35.routes[0].model
    assert await answer(chain) == "step 2 from backup"
    assert chain.pinned.spec.model == REQUESTY_GEMMA.routes[0].model


def test_chain_timeout_constants_match_v148_tuning():
    assert FallbackChain.FIRST_SIGN_S == 20.0
    assert FallbackChain.SILENCE_S == 45.0
    assert FallbackChain.TURN_CAP_S == 120.0


async def test_chain_accepts_custom_turn_cap_s():
    from app.llm.types import TextDelta

    class SlowChunks(ScriptedProvider):
        async def stream(self, request):
            yield TurnStarted()
            yield TextDelta("a")
            await asyncio.sleep(0.06)
            yield TextDelta("b")
            yield turn("ab")[-1]

    provider = SlowChunks()
    from app.llm.catalog import FREE, GOOGLE_FLASH_LITE_35
    from app.llm.chain import Route

    route = Route(FREE, GOOGLE_FLASH_LITE_35.routes[0], provider, uses_own_key=False)
    chain_short = FallbackChain([route])
    with pytest.raises(LLMError) as exc_info:
        async for _ in chain_short.stream(prompts(), turn_cap_s=0.02):
            pass
    assert exc_info.value.reason == "timed_out"

    chain_long = FallbackChain([route])
    out = [event async for event in chain_long.stream(prompts(), turn_cap_s=1.0)]
    assert any(isinstance(e, TextDelta) and e.text == "b" for e in out)
