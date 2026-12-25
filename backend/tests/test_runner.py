"""The agent loop, driven by a scripted model."""

import asyncio

import pytest

from app.agent.protocol import (
    Activity,
    AgentRunRequest,
    MessageDelta,
    NotesRequested,
    ProposalEvent,
    RunCompleted,
    RunFailed,
    RunStarted,
)
from app.agent.runner import MISSING_NOTES_ACTIVITY, AgentRunner, RunLimits
from app.agent.tools.registry import create_registries
from app.core.errors import InvalidRequest
from app.llm.base import LLMError
from app.llm.catalog import CLOUDFLARE_GEMMA, FREE, GOOGLE_FLASH_LITE_35
from app.llm.chain import FallbackChain, Route
from app.llm.types import ImagePart, TextDelta, ToolResultsMessage, TurnStarted
from tests.fakes import (
    FakeMathEngine,
    ScriptedProvider,
    attached_note,
    chain_of,
    document_canvas,
    run_request,
    turn,
)

COMPUTE = ("compute", {"expression": "2 + 2", "purpose": "the sum"})
WRITE = ("write_on_canvas", {"markdown": "Result", "region": "ink-1", "done": True})
ERASE = ("erase", {"regions": ["block-7"], "done": False})


async def collect(
    chain: FallbackChain, request: AgentRunRequest | None = None, **limits: float
) -> list:
    runner = AgentRunner(create_registries(FakeMathEngine()), RunLimits(**limits))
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
        ("annotate", {"style": "circle", "region": "ink-9"}, "Valid ids: ink-1, block-7"),
        ("annotate", {"style": "circle"}, "`region` is missing. Valid ids: ink-1, block-7"),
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


async def test_a_service_that_reads_little_is_not_asked_again_after_a_result():
    """It would refuse the second request, and a finished answer would look like a failure."""
    not_done = (WRITE[0], {**WRITE[1], "done": False})
    provider = ScriptedProvider(turn(calls=[not_done]))

    events = await collect(chain_of(provider, prompt_form="short"))

    assert len(provider.requests) == 1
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

    events = await collect(chain_of(provider), steps=3)

    assert len(provider.requests) == 3
    assert isinstance(events[-1], RunFailed)
    assert events[-1].error.code == "step_limit"


async def test_calls_beyond_the_limit_of_a_turn_are_skipped_and_the_model_is_told():
    notes = [("annotate", {"region": "ink-1", "style": "check", "note": str(i)}) for i in range(3)]
    provider = ScriptedProvider(turn(calls=notes), turn(calls=[WRITE]))

    events = await collect(chain_of(provider), tool_calls_per_turn=2)

    *_, (message, is_error) = tool_results(provider, step=1)
    assert is_error
    assert "only 2 calls per turn" in message
    assert len([event for event in events if isinstance(event, ProposalEvent)]) == 3
    assert isinstance(events[-1], RunCompleted)


async def test_without_calculation_time_left_a_run_can_only_write():
    plot = ("plot_function", {"functions": [{"expression": "x"}], "x_min": 0, "x_max": 1})
    provider = ScriptedProvider(turn(calls=[COMPUTE, plot, WRITE]), turn("The sum is missing."))

    events = await collect(chain_of(provider), compute_seconds=0)

    results = tool_results(provider, step=1)
    assert [is_error for _, is_error in results] == [True, True, False]
    assert "calculation time for this request is used up" in results[0][0]
    details = [e.detail for e in events if isinstance(e, Activity) and e.status == "error"]
    assert details == ["The calculation time is used up"] * 2
    assert isinstance(events[-1], RunCompleted)


async def test_calculations_use_up_the_time_of_the_run():
    class Slow(FakeMathEngine):
        async def run_compute(self, expression, *, timeout_s=5.0):
            await asyncio.sleep(0.02)
            return await super().run_compute(expression)

    provider = ScriptedProvider(turn(calls=[COMPUTE, COMPUTE]), turn("4"))
    runner = AgentRunner(create_registries(Slow()), RunLimits(compute_seconds=0.01))

    async for _ in runner.start(run_request(), chain_of(provider)):
        pass

    assert [is_error for _, is_error in tool_results(provider, step=1)] == [False, True]


async def test_a_run_that_takes_too_long_is_stopped_with_its_model():
    class Slow(ScriptedProvider):
        async def stream(self, request):
            yield TurnStarted()
            try:
                await asyncio.sleep(10)
            finally:
                self.closed_early = True

    provider = Slow()

    events = await collect(chain_of(provider), total_seconds=0.05)

    assert events[-1].error.code == "time_limit"
    assert provider.closed_early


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
        "Model 0 is busy right now. Try again in about 10 minutes, or connect your own AI "
        "account in the settings."
    )


async def test_when_every_model_is_out_of_credit_the_advice_is_an_own_key():
    broke = [ScriptedProvider([LLMError("no_credit", 402)]) for _ in range(2)]

    [failed] = await collect(chain_of(*broke))

    assert failed.error.code == "no_credit"
    assert "Connect your own AI account" in failed.error.message
    assert "Auto" not in failed.error.message, "it may be what the user chose"


async def test_the_user_is_told_when_their_own_key_did_not_work():
    broken = ScriptedProvider([LLMError("no_credit", 402)])
    provider = ScriptedProvider(turn("Hello"))

    events = await collect(chain_of(broken, provider, own_key=True))

    assert events[0].model.id == "model-1"
    assert events[1].status == "error"
    assert events[1].label == (
        "Your OpenRouter account has no credit for Model 0. "
        "The shared AI of InnKI answered instead."
    )


async def test_a_model_the_server_does_not_pay_for_asks_for_an_own_account():
    [failed] = await collect(chain_of())

    assert failed.error.code == "no_model"
    assert "Connect one in the settings" in failed.error.message


@pytest.mark.parametrize(
    ("error", "code", "told"),
    [
        (LLMError("bad_key", 401), "model_unavailable", "Cloudflare did not accept InnKI's key"),
        (LLMError("no_credit", 402), "model_unavailable", "used up what Cloudflare gives for free"),
        (LLMError("rejected", 400), "model_unavailable", "Cloudflare refused the question"),
        (LLMError("unavailable", 503), "model_unavailable", "did not answer"),
        (LLMError("rate_limited", 429, 1200), "rate_limited", "in about 20 minutes, or choose"),
    ],
)
async def test_a_free_model_chosen_by_name_says_what_is_wrong_with_it(error, code, told):
    [spec] = CLOUDFLARE_GEMMA.routes
    provider = ScriptedProvider(*[[error]] * 3)
    route = Route(CLOUDFLARE_GEMMA, spec, provider, uses_own_key=False)

    [failed] = await collect(FallbackChain([route]))

    assert failed.error.code == code
    assert told in failed.error.message


async def test_free_chain_names_the_concrete_model_and_provider():
    [spec] = GOOGLE_FLASH_LITE_35.routes
    provider = ScriptedProvider(turn("Hello"))
    route = Route(FREE, spec, provider, uses_own_key=False)

    events = await collect(FallbackChain([route]))

    assert events[0].model.id == GOOGLE_FLASH_LITE_35.id
    assert events[0].model.label == GOOGLE_FLASH_LITE_35.label
    assert events[0].model.service == "Google"


async def test_interruption_names_the_model_and_provider():
    [spec] = GOOGLE_FLASH_LITE_35.routes
    provider = ScriptedProvider([TurnStarted(), TextDelta("Hi"), LLMError("rate_limited", 429, 60)])
    route = Route(FREE, spec, provider, uses_own_key=False)

    events = await collect(FallbackChain([route]))

    failed = events[-1]
    assert failed.error.code == "interrupted"
    assert "Gemini 3.5 Flash-Lite (Google) reached its usage limit" in failed.error.message


async def test_ask_mode_offers_no_way_to_touch_the_canvas():
    provider = ScriptedProvider(turn("Because both sides are even."))

    await collect(chain_of(provider), run_request(mode="ask"))

    assert [tool.name for tool in provider.requests[0].tools] == ["compute"]


REWORK_TOOLS = {"replace_regions", "create_canvas"}


@pytest.mark.parametrize(
    ("version", "prompt_form", "can_rework"),
    [(1, "full", False), (2, "full", True), (2, "short", False), (3, "full", True)],
)
async def test_only_new_apps_and_long_prompts_get_the_tools_that_rework_a_document(
    version, prompt_form, can_rework
):
    provider = ScriptedProvider(turn("Hello"))
    chain = chain_of(provider, prompt_form=prompt_form)

    await collect(chain, run_request(version=version))

    [request] = provider.requests
    assert ({tool.name for tool in request.tools} >= REWORK_TOOLS) is can_rework
    assert (not REWORK_TOOLS & {tool.name for tool in request.tools}) is not can_rework
    assert all((name in request.system) is can_rework for name in REWORK_TOOLS)


async def test_a_mistake_found_while_tidying_is_told_in_the_chat():
    def replace(region: str, mistake: str) -> tuple[str, dict]:
        return "replace_regions", {"regions": [region], "markdown": "x", "mistakes": [mistake]}

    calls = [replace("ink-1", "Line 2 is wrong."), replace("block-7", "2 + 2 is 4.")]
    provider = ScriptedProvider(turn(calls=calls), turn())

    events = await collect(chain_of(provider), run_request(version=2))

    chat = "".join(event.text for event in events if isinstance(event, MessageDelta))
    assert chat == "Line 2 is wrong.\n\n2 + 2 is 4."
    proposals = [event.proposal for event in events if isinstance(event, ProposalEvent)]
    assert all("mistakes" not in proposal.to_wire() for proposal in proposals)


async def test_an_old_app_never_receives_a_proposal_it_does_not_know():
    replace = ("replace_regions", {"regions": ["ink-1"], "markdown": "x", "mistakes": []})
    provider = ScriptedProvider(turn(calls=[replace]), turn("Not possible."))

    events = await collect(chain_of(provider), run_request(version=1))

    assert not [event for event in events if isinstance(event, ProposalEvent)]
    assert "There is no tool 'replace_regions'" in tool_results(provider, step=1)[0][0]


@pytest.mark.parametrize(
    ("version", "prompt_form", "can_move"),
    [(1, "full", False), (2, "full", False), (3, "short", False), (3, "full", True)],
)
async def test_only_v3_apps_and_long_prompts_get_move_regions(version, prompt_form, can_move):
    provider = ScriptedProvider(turn("Hello"))
    chain = chain_of(provider, prompt_form=prompt_form)

    await collect(chain, run_request(version=version))

    [request] = provider.requests
    assert ("move_regions" in {tool.name for tool in request.tools}) is can_move
    assert ("move_regions" in request.system) is can_move


async def test_a_v2_app_never_receives_move_or_inside_placement():
    move = ("move_regions", {"regions": ["ink-1"], "to_region": "block-7", "side": "inside"})
    write_inside = (
        "write_on_canvas",
        {"markdown": "x", "region": "ink-1", "side": "inside", "done": True},
    )
    provider = ScriptedProvider(turn(calls=[move]), turn(calls=[write_inside]))

    events = await collect(chain_of(provider), run_request(version=2))

    assert "There is no tool 'move_regions'" in tool_results(provider, step=1)[0][0]
    proposals = [event.proposal for event in events if isinstance(event, ProposalEvent)]
    assert len(proposals) == 1
    assert proposals[0].kind == "write"
    assert proposals[0].placement == "auto"


async def test_a_short_prompt_stays_short_in_every_step():
    provider = ScriptedProvider(turn(calls=[COMPUTE]), turn("4"))
    request = run_request(version=2, canvas=document_canvas())

    await collect(chain_of(provider, prompt_form="short"), request)

    for request in provider.requests:
        images = [part for part in request.messages[0].parts if isinstance(part, ImagePart)]
        assert len(images) == 1


async def test_closing_the_stream_closes_the_model_call():
    provider = ScriptedProvider(turn("A long answer"))
    runner = AgentRunner(create_registries(FakeMathEngine()), RunLimits())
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

    runner = AgentRunner(create_registries(Broken()), RunLimits())
    stream = runner.start(run_request(), chain_of(ScriptedProvider(turn(calls=[COMPUTE]))))
    events = [event async for event in stream]

    assert events[-1].error.code == "internal_error"
    assert "secret" not in events[-1].error.message


def test_a_snapshot_that_is_not_an_image_is_refused_before_the_run_starts():
    request = run_request()
    request.canvas.snapshot.image_base64 = "aGVsbG8="
    runner = AgentRunner(create_registries(FakeMathEngine()), RunLimits())

    with pytest.raises(InvalidRequest):
        runner.start(request, chain_of())


# ----------------------------------------- Other notes -------------------------------------------

LIBRARY = [{"id": f"note-{number}", "title": f"Lecture {number}"} for number in range(1, 6)]
OPEN_NOTES = ("open_notes", {"notes": ["note-4"]})


async def open_notes(*turns, **fields) -> tuple[ScriptedProvider, list]:
    provider = ScriptedProvider(*turns)
    request = run_request(version=4, library=LIBRARY, **fields)
    return provider, await collect(chain_of(provider), request)


async def test_asking_for_notes_ends_the_run_so_that_the_app_can_bring_them():
    provider, events = await open_notes(turn(calls=[OPEN_NOTES, WRITE]))

    assert events[-1] == NotesRequested(note_ids=["note-4"])
    assert len(provider.requests) == 1
    # The same question comes again, so a result would be there twice.
    assert not [event for event in events if isinstance(event, ProposalEvent)]


async def test_only_notes_that_were_listed_can_be_asked_for_and_no_more_than_three():
    calls = [("open_notes", {"notes": ["note-9", *[f"note-{i}" for i in (5, 1, 1, 2, 3)]]})]

    _, events = await open_notes(turn(calls=calls))

    assert events[-1].note_ids == ["note-5", "note-1", "note-2"]


async def test_an_unknown_note_goes_back_to_the_model():
    provider, events = await open_notes(
        turn(calls=[("open_notes", {"notes": ["Lecture 4"]})]), turn(calls=[WRITE])
    )

    [(message, is_error)] = tool_results(provider, step=1)
    assert is_error
    assert "Valid ids: note-1" in message
    assert isinstance(events[-1], RunCompleted)


async def test_it_is_too_late_for_notes_once_there_is_a_result():
    not_done = (WRITE[0], {**WRITE[1], "done": False})

    provider, events = await open_notes(
        turn(calls=[not_done]), turn(calls=[OPEN_NOTES]), turn("That is all.")
    )

    assert tool_results(provider, step=2)[0][1]
    assert isinstance(events[-1], RunCompleted)


@pytest.mark.parametrize(
    ("fields", "is_offered"),
    [
        ({"library": LIBRARY}, True),
        ({"library": LIBRARY, "mode": "ask"}, True),
        ({"library": []}, False),
        ({"library": [], "notes": [attached_note()]}, False),
    ],
)
async def test_the_tool_for_notes_is_there_only_with_notes_to_open(fields, is_offered):
    provider = ScriptedProvider(turn("Hi"))

    await collect(chain_of(provider), run_request(version=4, **fields))

    [request] = provider.requests
    assert ("open_notes" in [tool.name for tool in request.tools]) is is_offered


@pytest.mark.parametrize("fields", [{"library": LIBRARY}, {"notes": [attached_note()]}])
@pytest.mark.parametrize("mode", ["agent", "ask"])
async def test_the_user_hears_that_a_model_with_little_room_got_no_other_notes(fields, mode):
    provider = ScriptedProvider(turn("Hi"))

    events = await collect(
        chain_of(provider, prompt_form="short"), run_request(version=4, mode=mode, **fields)
    )

    [notice] = [e for e in events if isinstance(e, Activity) and e.id == MISSING_NOTES_ACTIVITY]
    assert "without your other notes" in notice.label
    [request] = provider.requests
    assert "open_notes" not in [tool.name for tool in request.tools]
