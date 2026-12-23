"""The agent loop, driven by a scripted model."""

import pytest

from app.agent.protocol import (
    Activity,
    AgentRunRequest,
    MessageDelta,
    ProposalEvent,
    RunCompleted,
    RunFailed,
    RunStarted,
)
from app.agent.runner import AgentRunner
from app.agent.tools.registry import create_registries
from app.core.errors import InvalidRequest
from app.llm.base import LLMError
from app.llm.chain import FallbackChain
from app.llm.types import TextDelta, ToolResultsMessage, TurnStarted
from tests.fakes import FakeMathEngine, ScriptedProvider, chain_of, run_request, turn

COMPUTE = ("compute", {"expression": "2 + 2", "purpose": "the sum"})
WRITE = ("write_on_canvas", {"markdown": "Result", "region": "ink-1", "done": True})
ERASE = ("erase", {"regions": ["block-7"], "done": False})


async def collect(
    chain: FallbackChain, request: AgentRunRequest | None = None, max_steps: int = 8
) -> list:
    runner = AgentRunner(create_registries(FakeMathEngine()), max_steps)
    return [event async for event in runner.start(request or run_request(), chain)]


def tool_results(provider: ScriptedProvider, step: int) -> list[tuple[str, bool]]:
    """What the model was told before its call number `step`."""
    last = provider.requests[step].messages[-1]
    assert isinstance(last, ToolResultsMessage)
    return [(result.content, result.is_error) for result in last.results]


async def test_a_run_reports_model_then_reading_then_work_then_completion():
    provider = ScriptedProvider(turn("I read the last digit as 3.", calls=[WRITE]))

    events = await collect(chain_of(provider))

    assert [type(event) for event in events] == [
        RunStarted,
        Activity,  # reading, running
        Activity,  # reading, done
        MessageDelta,
        Activity,  # writing, running
        ProposalEvent,
        Activity,  # writing, done
        RunCompleted,
    ]
    assert events[0].model.label == "Model 0"
    assert [(e.label, e.status) for e in events if isinstance(e, Activity)] == [
        ("Reading your handwriting", "running"),
        ("Reading your handwriting", "done"),
        ("Writing on the canvas", "running"),
        ("Wrote the result", "done"),
    ]


async def test_the_model_is_not_asked_again_once_it_marked_the_request_as_done():
    provider = ScriptedProvider(turn(calls=[ERASE]), turn(calls=[WRITE]))

    events = await collect(chain_of(provider))

    assert len(provider.requests) == 2
    assert len([event for event in events if isinstance(event, ProposalEvent)]) == 2
    assert isinstance(events[-1], RunCompleted)


async def test_a_run_that_produced_nothing_is_a_failure():
    events = await collect(chain_of(ScriptedProvider(turn())))

    assert events[-1].error.code == "no_answer"


async def test_the_model_sees_computed_results_even_if_it_already_wrote():
    provider = ScriptedProvider(turn(calls=[COMPUTE, WRITE]), turn())

    events = await collect(chain_of(provider))

    assert [is_error for _, is_error in tool_results(provider, step=1)] == [False, False]
    assert isinstance(events[-1], RunCompleted)


async def test_usage_is_summed_over_all_model_calls():
    provider = ScriptedProvider(turn(calls=[COMPUTE]), turn(text="4"))

    completed = (await collect(chain_of(provider)))[-1]

    assert (completed.usage.input_tokens, completed.usage.output_tokens) == (200, 20)


async def test_computed_values_go_to_the_model_and_not_to_the_canvas():
    provider = ScriptedProvider(turn(calls=[COMPUTE]), turn(text="4"))

    events = await collect(chain_of(provider))

    assert tool_results(provider, step=1) == [("4\nLaTeX: 4", False)]
    assert not [event for event in events if isinstance(event, ProposalEvent)]
    assert "Computed the sum" in [e.label for e in events if isinstance(e, Activity)]


@pytest.mark.parametrize(
    ("name", "arguments", "hint"),
    [
        ("write_on_canvas", {"markdown": "x", "region": "ink-9"}, "Valid ids: ink-1, block-7"),
        ("write_on_canvas", {"markdown": "x"}, "`region` is missing. Valid ids: ink-1, block-7"),
        ("write_on_canvas", {"region": "ink-1"}, "markdown"),
        ("write_on_canvas", '{"markdown": "x', "JSON"),
        ("compute", {"expression": "foo", "purpose": "x"}, "unknown name 'foo'"),
        ("sing", {}, "Available: write_on_canvas"),
    ],
)
async def test_a_bad_tool_call_goes_back_to_the_model_which_can_repair_it(name, arguments, hint):
    provider = ScriptedProvider(turn(calls=[(name, arguments)]), turn(calls=[WRITE]))

    events = await collect(chain_of(provider))

    [(message, is_error)] = tool_results(provider, step=1)
    assert is_error
    assert hint in message
    assert len([event for event in events if isinstance(event, ProposalEvent)]) == 1
    assert isinstance(events[-1], RunCompleted)


async def test_repeating_a_proposal_does_not_show_it_twice():
    not_done = (WRITE[0], {**WRITE[1], "done": False})
    provider = ScriptedProvider(turn(calls=[not_done]), turn(calls=[WRITE]))

    events = await collect(chain_of(provider))

    assert len([event for event in events if isinstance(event, ProposalEvent)]) == 1


async def test_activity_ids_stay_unique_when_a_provider_reuses_call_ids():
    provider = ScriptedProvider(turn(calls=[COMPUTE]), turn(calls=[COMPUTE]), turn("4"))

    events = await collect(chain_of(provider))

    finished = [e.id for e in events if isinstance(e, Activity) and e.status == "done"]
    assert len(finished) == len(set(finished)) == 3


async def test_a_run_stops_at_the_step_limit():
    provider = ScriptedProvider(*[turn(calls=[COMPUTE]) for _ in range(5)])

    events = await collect(chain_of(provider), max_steps=3)

    assert len(provider.requests) == 3
    assert isinstance(events[-1], RunFailed)
    assert events[-1].error.code == "step_limit"


async def test_tool_calls_of_a_cut_off_turn_are_not_executed():
    provider = ScriptedProvider(turn(calls=[WRITE], stop_reason="max_tokens"))

    events = await collect(chain_of(provider))

    assert not [event for event in events if isinstance(event, ProposalEvent)]
    assert events[-1].error.code == "answer_too_long"


async def test_the_providers_own_message_is_replayed_untouched():
    raw = object()  # stands for Claude's content blocks, thinking included
    provider = ScriptedProvider(turn(calls=[COMPUTE], raw=raw), turn("4"))

    await collect(chain_of(provider))

    assert provider.requests[1].messages[-2].raw is raw


async def test_a_failure_in_the_middle_of_an_answer_fails_the_run():
    broken = [TurnStarted(), TextDelta("The ans"), LLMError("unavailable")]
    backup = ScriptedProvider(turn("Never used"))

    events = await collect(chain_of(ScriptedProvider(broken), backup))

    assert events[-1].error.code == "interrupted"
    assert backup.requests == []


async def test_a_run_waits_for_a_busy_model_and_says_so(monkeypatch):
    monkeypatch.setattr(FallbackChain, "RETRY_DELAYS_S", (0.01,))
    limited = [LLMError("rate_limited", 429)]
    provider = ScriptedProvider(turn(calls=[COMPUTE]), limited, turn(calls=[WRITE]))

    events = await collect(chain_of(provider))

    notices = [(e.label, e.status) for e in events if isinstance(e, Activity) and "wait" in e.id]
    assert notices == [
        ("The AI is busy. Trying again in 1 second", "running"),
        ("Waited 1 second", "done"),
    ]
    assert isinstance(events[-1], RunCompleted)


async def test_a_model_that_starts_twice_is_announced_once():
    overloaded = [TurnStarted(), LLMError("unavailable", 529)]

    events = await collect(chain_of(ScriptedProvider(overloaded, turn("Hello"))))

    assert len([event for event in events if isinstance(event, RunStarted)]) == 1
    assert isinstance(events[-1], RunCompleted)


async def test_a_run_that_loses_its_model_to_a_long_limit_says_when_to_come_back():
    limited = [LLMError("rate_limited", 429, retry_after_s=1200)]

    events = await collect(chain_of(ScriptedProvider(turn(calls=[COMPUTE]), limited)))

    assert events[-1].error.code == "interrupted"
    assert "Try again in about 20 minutes" in events[-1].error.message


async def test_losing_the_model_after_the_request_was_done_is_not_a_failure():
    lost = [LLMError("rate_limited", 429, retry_after_s=3600)]
    provider = ScriptedProvider(turn(calls=[COMPUTE, WRITE]), lost)

    events = await collect(chain_of(provider))

    assert isinstance(events[-1], RunCompleted)


@pytest.mark.parametrize(
    ("waits", "advice"),
    [
        ([40, None], "Try again in about 40 seconds"),
        ([3000, None], "Try again in a few minutes"),
        ([3000, 1200], "Try again in about 20 minutes"),
    ],
)
async def test_the_advice_when_to_retry_is_as_exact_as_the_providers_were(waits, advice):
    limited = [LLMError("rate_limited", 429, retry_after_s=wait) for wait in waits]
    # Each provider refuses the first try and both retries.
    providers = [ScriptedProvider(*[[error]] * 3) for error in limited]

    events = await collect(chain_of(*providers))

    assert advice in events[-1].error.message


async def test_a_run_without_any_working_model_only_reports_the_failure():
    limited = LLMError("rate_limited", 429, retry_after_s=600)

    events = await collect(chain_of(ScriptedProvider([limited])))

    assert [type(event) for event in events] == [RunFailed]
    assert events[0].error.code == "rate_limited"
    assert events[0].error.message == (
        "Model 0 is busy right now. Try again in about 10 minutes, or connect your own key in "
        "the settings."
    )


async def test_the_user_is_told_when_their_own_key_did_not_work():
    broken = ScriptedProvider([LLMError("no_credit", 402)])
    provider = ScriptedProvider(turn("Hello"))

    events = await collect(chain_of(broken, provider, own_key=True))

    assert events[0].model.id == "model-1"
    assert events[1].status == "error"
    assert events[1].label == "Your OpenRouter account has no credit for Model 0."


async def test_ask_mode_offers_no_way_to_touch_the_canvas():
    provider = ScriptedProvider(turn("Because both sides are even."))

    await collect(chain_of(provider), run_request(mode="ask"))

    assert [tool.name for tool in provider.requests[0].tools] == ["compute"]


async def test_closing_the_stream_closes_the_model_call():
    provider = ScriptedProvider(turn("A long answer"))
    runner = AgentRunner(create_registries(FakeMathEngine()), max_steps=8)
    events = runner.start(run_request(), chain_of(provider))

    async for event in events:
        if isinstance(event, MessageDelta):
            break
    await events.aclose()

    assert provider.closed_early


async def test_a_crash_is_reported_without_details():
    class Broken(FakeMathEngine):
        async def run_compute(self, expression, *, timeout_s=5.0):
            raise RuntimeError("secret detail")

    runner = AgentRunner(create_registries(Broken()), max_steps=8)
    stream = runner.start(run_request(), chain_of(ScriptedProvider(turn(calls=[COMPUTE]))))
    events = [event async for event in stream]

    assert events[-1].error.code == "internal_error"
    assert "secret" not in events[-1].error.message


def test_a_snapshot_that_is_not_an_image_is_refused_before_the_run_starts():
    request = run_request()
    request.canvas.snapshot.image_base64 = "aGVsbG8="
    runner = AgentRunner(create_registries(FakeMathEngine()), max_steps=8)

    with pytest.raises(InvalidRequest):
        runner.start(request, chain_of())
