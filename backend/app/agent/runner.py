import asyncio
import json
import logging
import time
import uuid
from collections.abc import AsyncGenerator, Callable, Mapping, Sequence
from contextlib import aclosing
from dataclasses import dataclass, replace
from typing import Literal, get_args

from app.agent import failures
from app.agent.context import build_messages, check_request
from app.agent.profiles import Profile, can_open_notes, profile_for
from app.agent.prompts import SYSTEM_PROMPTS
from app.agent.protocol import (
    Activity,
    AgentEvent,
    AgentRunRequest,
    EditProposal,
    ErrorInfo,
    MessageDelta,
    ModelRef,
    NotesRequested,
    ProposalEvent,
    ReplaceProposal,
    RunCompleted,
    RunFailed,
    RunStarted,
    Usage,
    WriteProposal,
)
from app.agent.regions import RegionIndex
from app.agent.tools.base import ToolContext, ToolInputError
from app.agent.tools.notes import OpenNotes
from app.agent.tools.registry import ToolRegistry
from app.core.errors import describe_seconds
from app.llm.accounts import ALL_SERVICES
from app.llm.base import LLMError
from app.llm.catalog import FREE, model_for_route
from app.llm.chain import FallbackChain, NoRouteAvailable
from app.llm.types import (
    Message,
    Prompt,
    PromptForm,
    TextDelta,
    TokenUsage,
    ToolCall,
    ToolCallStarted,
    ToolResult,
    ToolResultsMessage,
    TurnFinished,
    TurnStarted,
    Waiting,
)

logger = logging.getLogger(__name__)
AgentEvents = AsyncGenerator[AgentEvent, None]
OWN_KEY_ACTIVITY = "own-key"
RunStatus = Literal["completed", "failed", "cancelled"]
_COMPUTE_TOOL = "compute"
_ERASE_TOOL = "erase"
_FOLLOW_ERASE_TOOLS = frozenset(
    {"write_on_canvas", "draw_graph", "draw_sketch", "plot_function", "move_regions"}
)
_FINAL_STEP_NUDGE = (
    "\n\n[Final step: do not call compute. Emit your final canvas proposal with done=true "
    "or give your final reply now.]"
)
_DUPLICATE_CONTENT_MESSAGE = (
    "You already wrote this exact content on the canvas in this turn. "
    "Finish with no extra tool calls."
)


@dataclass(frozen=True)
class RunLimits:
    steps: int = 8
    tool_calls_per_turn: int = 12
    compute_seconds: float = 20
    total_seconds: float = 300
    max_compute_calls: int = 10
    max_consecutive_error_turns: int = 3


@dataclass(frozen=True)
class RunReport:
    status: RunStatus
    error_code: str | None
    usage: TokenUsage
    seconds: float
    is_continued: bool = False


OnRunEnd = Callable[[RunReport], None]


class AgentRunner:
    def __init__(self, registries: Mapping[Profile, ToolRegistry], limits: RunLimits) -> None:
        self._registries = registries
        self._limits = limits

    def start(
        self,
        request: AgentRunRequest,
        chain: FallbackChain,
        *,
        misses_own_keys: bool = False,
        on_end: OnRunEnd | None = None,
    ) -> AgentEvents:
        check_request(request)
        run = _Run(
            tools=self._tools_for(request, "full"),
            chain=chain,
            misses_own_keys=misses_own_keys,
            prompts={form: self._prompt(request, form) for form in get_args(PromptForm)},
            context=ToolContext(
                RegionIndex(request.canvas),
                request.answer_style,
                library=tuple(note.id for note in request.library),
            ),
            reading_label=_reading_label(request),
            limits=self._limits,
            on_end=on_end,
        )
        return run.events()

    def _prompt(self, request: AgentRunRequest, size: PromptForm) -> Prompt:
        return Prompt(
            system=SYSTEM_PROMPTS[profile_for(request, size)],
            tools=self._tools_for(request, size).specs,
            messages=build_messages(request, size),
        )

    def _tools_for(self, request: AgentRunRequest, size: PromptForm) -> ToolRegistry:
        tools = self._registries[profile_for(request, size)]
        return tools.extended_by(OpenNotes()) if can_open_notes(request, size) else tools


class _Run:
    def __init__(
        self,
        *,
        tools: ToolRegistry,
        chain: FallbackChain,
        misses_own_keys: bool,
        prompts: Mapping[PromptForm, Prompt],
        context: ToolContext,
        reading_label: str,
        limits: RunLimits,
        on_end: OnRunEnd | None,
    ) -> None:
        self._id = f"run-{uuid.uuid4().hex[:12]}"
        self._tools = tools
        self._chain = chain
        self._misses_own_keys = misses_own_keys
        self._prompts = prompts
        self._steps: list[Message] = []
        self._context = context
        self._reading_label = reading_label
        self._limits = limits
        self._on_end = on_end
        self._compute_seconds = 0.0
        self._compute_calls = 0
        self._consecutive_error_turns = 0
        self._failed_calls: set[tuple[str, str]] = set()
        self._written_keys: set[tuple[str, ...]] = set()
        self._usage = TokenUsage()
        self._proposed: set[str] = set()
        self._has_started = False
        self._has_spoken = False
        self._is_marked_done = False
        self._requested_notes: tuple[str, ...] = ()

    async def events(self) -> AgentEvents:
        started_at = time.monotonic()
        status: RunStatus = "cancelled"
        error_code: str | None = None
        try:
            async with aclosing(self._loop()) as events:
                async for event in _until_deadline(events, self._limits.total_seconds):
                    yield event
            status = "completed"
            yield self._last_event()
        except _Stopped as stop:
            status, error_code = "failed", stop.error.code
            yield RunFailed(error=stop.error)
        except Exception:
            status, error_code = "failed", failures.INTERNAL.code
            logger.exception("Run %s crashed", self._id)
            yield RunFailed(error=failures.INTERNAL)
        finally:
            route = self._chain.pinned
            seconds = time.monotonic() - started_at
            logger.info(
                "Run %s %s: model=%s tokens=%d+%d cached=%d seconds=%.1f",
                self._id,
                error_code or status,
                route.spec.model if route else None,
                self._usage.input_tokens,
                self._usage.output_tokens,
                self._usage.cache_read_tokens,
                seconds,
            )
            if self._on_end:
                is_continued = bool(self._requested_notes) and not self._has_spoken
                self._on_end(RunReport(status, error_code, self._usage, seconds, is_continued))

    def _last_event(self) -> AgentEvent:
        if self._requested_notes:
            return NotesRequested(note_ids=list(self._requested_notes))
        return RunCompleted(
            usage=Usage(
                input_tokens=self._usage.input_tokens, output_tokens=self._usage.output_tokens
            )
        )

    async def _loop(self) -> AgentEvents:
        for step in range(self._limits.steps):
            turn: TurnFinished | None = None
            async with aclosing(self._model_turn(step)) as events:
                async for event in events:
                    if isinstance(event, TurnFinished):
                        turn = event
                    else:
                        yield event
            if turn is None:
                return
            self._usage += turn.usage
            if turn.stop_reason in failures.STOPPED_EARLY:
                raise _Stopped(failures.STOPPED_EARLY[turn.stop_reason])
            if not turn.message.tool_calls:
                if not (self._proposed or self._has_spoken):
                    raise _Stopped(failures.NO_ANSWER)
                return

            ordered_runs: list[_ToolRun | None] = [None] * len(turn.message.tool_calls)
            execution = _execution_order(turn.message.tool_calls)
            idx = 0
            while idx < len(execution):
                position, call = execution[idx]
                if call.name == _COMPUTE_TOOL:
                    batch: list[tuple[int, ToolCall]] = []
                    while idx < len(execution) and execution[idx][1].name == _COMPUTE_TOOL:
                        batch.append(execution[idx])
                        idx += 1
                    async for batch_pos, tool_run in self._execute_compute_batch(step, batch):
                        ordered_runs[batch_pos] = tool_run
                        for event in tool_run.events:
                            yield event
                    continue
                idx += 1
                await asyncio.sleep(0)
                tool_run = self._refuse(step, position, call) or await self._run_tool(step, call)
                if tool_run.requested_notes:
                    self._requested_notes = tool_run.requested_notes
                    return
                ordered_runs[position] = tool_run
                for event in tool_run.events:
                    yield event

            tool_runs = [run for run in ordered_runs if run is not None]
            has_error = any(run.result.is_error for run in tool_runs)
            completed_cleanly = any(run.completes_request for run in tool_runs) and not has_error
            self._is_marked_done |= completed_cleanly
            if completed_cleanly and all(run.is_proposal for run in tool_runs):
                return
            if tool_runs and all(run.is_duplicate for run in tool_runs):
                return
            if tool_runs and all(run.result.is_error for run in tool_runs):
                self._consecutive_error_turns += 1
                if self._consecutive_error_turns >= self._limits.max_consecutive_error_turns:
                    if self._proposed or self._has_spoken:
                        return
                    raise _Stopped(failures.STEP_LIMIT)
            else:
                self._consecutive_error_turns = 0

            results = [run.result for run in tool_runs]
            if self._limits.steps > 1 and step == self._limits.steps - 2 and results:
                results[-1] = replace(results[-1], content=results[-1].content + _FINAL_STEP_NUDGE)
            self._steps += [turn.message, ToolResultsMessage(tuple(results))]

        if self._proposed or self._has_spoken:
            return
        raise _Stopped(failures.STEP_LIMIT)

    async def _execute_compute_batch(
        self, step: int, batch: list[tuple[int, ToolCall]]
    ) -> AsyncGenerator[tuple[int, "_ToolRun"], None]:
        refused: dict[int, _ToolRun] = {}
        to_run: list[tuple[int, ToolCall]] = []
        planned_compute = self._compute_calls
        for position, call in batch:
            rejection = self._refuse(step, position, call, planned_compute=planned_compute)
            if rejection is not None:
                refused[position] = rejection
            else:
                planned_compute += 1
                to_run.append((position, call))
        ran: dict[int, _ToolRun] = {}
        if to_run:
            self._compute_calls += len(to_run)
            outcomes = await asyncio.gather(
                *(self._run_tool(step, call, count_compute=False) for _, call in to_run)
            )
            for (position, _), tool_run in zip(to_run, outcomes, strict=True):
                ran[position] = tool_run
        for position, _ in batch:
            yield position, refused.get(position) or ran[position]

    async def _model_turn(self, step: int) -> AsyncGenerator[AgentEvent | TurnFinished, None]:
        is_reading = step == 0
        waiting: Waiting | None = None
        stream = self._chain.stream(self._prompts, self._steps)
        try:
            async with aclosing(stream) as events:
                async for event in events:
                    if waiting:
                        yield _wait_notice(step, waiting, is_over=True)
                        waiting = None
                    if is_reading and not isinstance(event, TurnStarted | Waiting):
                        is_reading = False
                        yield self._reading("done")
                    match event:
                        case Waiting():
                            waiting = event
                            yield _wait_notice(step, waiting, is_over=False)
                        case TurnStarted():
                            if not self._has_started:
                                self._has_started = True
                                for opening in self._opening_events():
                                    yield opening
                        case TextDelta(text):
                            self._has_spoken = True
                            yield MessageDelta(text=text)
                        case ToolCallStarted(id=call_id, name=name):
                            yield Activity(
                                id=_activity_id(step, call_id),
                                status="running",
                                label=self._tools.running_label(name),
                            )
                        case TurnFinished():
                            yield event
        except NoRouteAvailable as error:
            raise _Stopped(failures.explain_no_route(error)) from error
        except LLMError as error:
            logger.warning("Run %s lost its model: %s", self._id, error)
            if self._is_marked_done:
                return
            raise _Stopped(failures.explain_interruption(error, self._chain.pinned)) from error

    def _opening_events(self) -> list[AgentEvent]:
        route = self._chain.pinned
        assert route is not None
        shown = model_for_route(route.spec) if route.model.id == FREE.id else None
        target = shown or route.model
        service = ALL_SERVICES[route.spec.account].label
        events: list[AgentEvent] = [
            RunStarted(
                run_id=self._id, model=ModelRef(id=target.id, label=target.label, service=service)
            )
        ]
        if route.uses_own_key:
            notice = failures.missing_abilities_notice(route)
        else:
            notice = failures.own_key_notice(self._chain.failures)
            if not notice and self._misses_own_keys:
                notice = failures.OWN_KEYS_UNREADABLE
        if notice:
            events.append(Activity(id=OWN_KEY_ACTIVITY, status="error", label=notice))
        if route.spec.prompt_form in ("no-images", "text-only"):
            self._reading_label = "Reading the typed text"
        return [*events, self._reading("running")]

    def _reading(self, status: Literal["running", "done"]) -> Activity:
        return Activity(id="reading", status=status, label=self._reading_label)

    def _refuse(
        self,
        step: int,
        position: int,
        call: ToolCall,
        *,
        planned_compute: int | None = None,
    ) -> "_ToolRun | None":
        max_calls = self._limits.tool_calls_per_turn
        if position >= max_calls:
            return self._failed(
                step,
                call,
                f"Skipped: only {max_calls} calls per turn. Repeat this one if it still matters.",
                detail="Too many at once",
            )
        if _call_key(call) in self._failed_calls:
            return self._failed(
                step,
                call,
                f"You already tried this exact `{call.name}` call and it failed. "
                "Do not repeat it; change arguments, use another tool, or reply directly.",
                detail="Repeated failed call",
            )
        if call.name == _COMPUTE_TOOL and self._limits.steps > 1 and step == self._limits.steps - 1:
            return self._failed(
                step,
                call,
                "Final step reached: do not call compute now. "
                "Emit your final canvas proposal with done=true or reply directly.",
                detail="Final step",
            )
        compute_used = self._compute_calls if planned_compute is None else planned_compute
        if call.name == _COMPUTE_TOOL and compute_used >= self._limits.max_compute_calls:
            return self._failed(
                step,
                call,
                f"Compute call limit ({self._limits.max_compute_calls}) reached for this request. "
                "Use the results you have and finish now.",
                detail="Compute limit reached",
            )
        if self._compute_seconds >= self._limits.compute_seconds and self._tools.uses_math_engine(
            call.name
        ):
            return self._failed(
                step,
                call,
                "The calculation time for this request is used up. Finish with what you have, "
                "and tell the user in one sentence what is missing.",
                detail="The calculation time is used up",
            )
        if self._proposed and call.name == OpenNotes.name:
            return self._failed(
                step,
                call,
                "Too late: you already gave results. Finish with what you have.",
                detail="The answer has already begun",
            )
        return None

    async def _run_tool(
        self, step: int, call: ToolCall, *, count_compute: bool = True
    ) -> "_ToolRun":
        activity_id = _activity_id(step, call.id)
        if count_compute and call.name == _COMPUTE_TOOL:
            self._compute_calls += 1
        started_at = time.monotonic()
        try:
            outcome = await self._tools.execute(call, self._context)
        except ToolInputError as error:
            if not error.retryable:
                self._failed_calls.add(_call_key(call))
            return self._failed(step, call, str(error), detail="Trying again")
        finally:
            if self._tools.uses_math_engine(call.name):
                self._compute_seconds += time.monotonic() - started_at

        result = ToolResult(call.id, outcome.reply)
        if outcome.requested_notes:
            return _ToolRun(result, (), requested_notes=outcome.requested_notes)
        done = Activity(id=activity_id, status="done", label=outcome.label, detail=outcome.detail)
        if outcome.proposal is None:
            return _ToolRun(result, (done,))
        content = outcome.proposal.model_dump_json(exclude={"id"})
        is_exact_dup = content in self._proposed
        write_key = _write_dedup_key(outcome.proposal)
        replace_targets = _replace_dedup_keys(outcome.proposal)
        is_same_write_dup = write_key is not None and (
            write_key in self._written_keys
            or (
                isinstance(outcome.proposal, WriteProposal)
                and outcome.proposal.anchor.region_id is not None
                and (
                    "replace",
                    outcome.proposal.anchor.region_id,
                    outcome.proposal.markdown.strip(),
                )
                in self._written_keys
            )
        )
        is_duplicate = is_exact_dup or is_same_write_dup
        if is_duplicate:
            dup_msg = (
                _DUPLICATE_CONTENT_MESSAGE
                if is_same_write_dup and not is_exact_dup
                else "Already proposed. Do not call this again; finish now."
            )
            result = ToolResult(call.id, dup_msg)
            events: list[AgentEvent] = [done]
        else:
            events = [ProposalEvent(proposal=outcome.proposal), done]
            if outcome.remark:
                events.insert(0, self._say(outcome.remark))
            self._proposed.add(content)
            if write_key is not None:
                self._written_keys.add(write_key)
            for key in replace_targets:
                self._written_keys.add(key)
        return _ToolRun(
            result,
            tuple(events),
            is_proposal=True,
            completes_request=outcome.completes_request,
            is_duplicate=is_duplicate,
        )

    def _say(self, sentence: str) -> MessageDelta:
        text = f"\n\n{sentence}" if self._has_spoken else sentence
        self._has_spoken = True
        return MessageDelta(text=text)

    def _failed(self, step: int, call: ToolCall, reply: str, detail: str) -> "_ToolRun":
        return _ToolRun(
            ToolResult(call.id, reply, is_error=True),
            (
                Activity(
                    id=_activity_id(step, call.id),
                    status="error",
                    label=self._tools.running_label(call.name),
                    detail=detail,
                ),
            ),
        )


@dataclass(frozen=True)
class _ToolRun:
    result: ToolResult
    events: tuple[AgentEvent, ...]
    is_proposal: bool = False
    completes_request: bool = False
    is_duplicate: bool = False
    requested_notes: tuple[str, ...] = ()


class _Stopped(Exception):
    def __init__(self, error: ErrorInfo) -> None:
        super().__init__(error.code)
        self.error = error


def _call_key(call: ToolCall) -> tuple[str, str]:
    try:
        normalized = json.dumps(json.loads(call.arguments_json), sort_keys=True, ensure_ascii=False)
    except ValueError:
        normalized = call.arguments_json.strip()
    return (call.name, normalized)


def _write_dedup_key(proposal: object) -> tuple[str, ...] | None:
    if isinstance(proposal, WriteProposal):
        anchor_key = proposal.anchor.model_dump_json(exclude_none=True)
        return ("write", proposal.style, proposal.placement, anchor_key, proposal.markdown.strip())
    return None


def _replace_dedup_keys(proposal: object) -> list[tuple[str, ...]]:
    if isinstance(proposal, ReplaceProposal):
        md = proposal.markdown.strip()
        return [("replace", region_id, md) for region_id in proposal.region_ids]
    if isinstance(proposal, EditProposal):
        return [("replace", proposal.block_id, proposal.markdown.strip())]
    return []


async def _until_deadline(events: AgentEvents, seconds: float) -> AgentEvents:
    deadline = asyncio.get_running_loop().time() + seconds
    while True:
        try:
            async with asyncio.timeout_at(deadline):
                event = await anext(events)
        except StopAsyncIteration:
            return
        except TimeoutError as error:
            raise _Stopped(failures.TIME_LIMIT) from error
        yield event


def _execution_order(calls: Sequence[ToolCall]) -> list[tuple[int, ToolCall]]:
    indexed = list(enumerate(calls))
    open_calls = [item for item in indexed if item[1].name == OpenNotes.name]
    rest = [item for item in indexed if item[1].name != OpenNotes.name]
    has_erase = any(call.name == _ERASE_TOOL for _, call in rest)
    has_follow = any(call.name in _FOLLOW_ERASE_TOOLS for _, call in rest)
    if has_erase and has_follow:
        rest = [
            *(item for item in rest if item[1].name == _ERASE_TOOL),
            *(item for item in rest if item[1].name != _ERASE_TOOL),
        ]
    return [*open_calls, *rest]


def _activity_id(step: int, call_id: str) -> str:
    return f"tool-{step}-{call_id}"


def _wait_notice(step: int, waiting: Waiting, *, is_over: bool) -> Activity:
    duration = describe_seconds(waiting.seconds)
    return Activity(
        id=f"waiting-{step}",
        status="done" if is_over else "running",
        label=f"Waited {duration}" if is_over else f"The AI is busy. Trying again in {duration}",
    )


def _reading_label(request: AgentRunRequest) -> str:
    kinds = {region.kind for region in request.canvas.regions}
    if request.canvas.focus == "selection":
        return "Reading your selection"
    if "ink" in kinds:
        return "Reading your handwriting"
    if "pdf-page" in kinds:
        return "Reading the page"
    return "Looking at the canvas"
