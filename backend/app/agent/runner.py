"""The agent loop: call the model, run the tools it asks for, repeat until it is done.

A run ends when a turn has no tool calls, or when all of its calls became proposals and the model
marked the request as done. Asking it once more would cost the user time, and a free model a good
part of its small quota, only to hear "Done."
"""

import asyncio
import logging
import time
import uuid
from collections.abc import AsyncGenerator, Callable, Mapping
from contextlib import aclosing
from dataclasses import dataclass
from typing import Literal, get_args

from app.agent import failures
from app.agent.context import build_messages, check_request
from app.agent.profiles import Profile, can_open_notes, profile_for
from app.agent.prompts import SYSTEM_PROMPTS
from app.agent.protocol import (
    Activity,
    AgentEvent,
    AgentRunRequest,
    ErrorInfo,
    MessageDelta,
    ModelRef,
    NotesRequested,
    ProposalEvent,
    RunCompleted,
    RunFailed,
    RunStarted,
    Usage,
)
from app.agent.regions import RegionIndex
from app.agent.tools.base import ToolContext, ToolInputError
from app.agent.tools.notes import OpenNotes
from app.agent.tools.registry import ToolRegistry
from app.core.durations import describe_seconds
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

# The app keeps these rows in view when it folds the others, because the user has to know them: the
# own key or model that did not work, and other notes that the answer does without.
OWN_KEY_ACTIVITY = "own-key"
MISSING_NOTES_ACTIVITY = "missing-notes"


@dataclass(frozen=True)
class RunLimits:
    """How much one run may use. The workers of the math engine are shared by all users."""

    steps: int = 8
    tool_calls_per_turn: int = 12
    # Waiting for a free worker counts too. A calculation that has started is not cut short.
    compute_seconds: float = 20
    total_seconds: float = 300


RunStatus = Literal["completed", "failed", "cancelled"]


@dataclass(frozen=True)
class RunReport:
    """How a run ended, for whoever keeps records. Says nothing about its content."""

    status: RunStatus
    error_code: str | None
    usage: TokenUsage
    seconds: float
    # It gave nothing but the wish for other notes. The app asks the same question again with them.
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
        """Check the request now (raises InvalidRequest) and return the run's event stream.

        The stream starts with `run.started` and ends with `run.completed`, `run.failed` or, when
        the model needs other notes of the user first, `notes.requested`. While no model has
        started yet, the only events are waiting notices and a final `run.failed`.
        Closing it stops all work. `misses_own_keys`: the user has saved keys that `chain` may lack.
        `on_end` is called however the run ends. That can be in the middle of a cancellation, so it
        must neither wait nor fail.
        """
        check_request(request)
        run = _Run(
            tools=self._tools_for(request, "full"),
            chain=chain,
            misses_own_keys=misses_own_keys,
            prompts={form: self._prompt(request, form) for form in get_args(PromptForm)},
            context=ToolContext(
                RegionIndex(request.canvas),
                request.answer_style,
                protocol_version=request.version,
                library=tuple(note.id for note in request.library),
            ),
            uses_other_notes=bool(request.notes or request.library),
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
    """State of one run."""

    def __init__(
        self,
        *,
        tools: ToolRegistry,
        chain: FallbackChain,
        misses_own_keys: bool,
        prompts: Mapping[PromptForm, Prompt],
        context: ToolContext,
        uses_other_notes: bool,
        reading_label: str,
        limits: RunLimits,
        on_end: OnRunEnd | None,
    ) -> None:
        self._id = f"run-{uuid.uuid4().hex[:12]}"
        self._tools = tools
        self._chain = chain
        self._misses_own_keys = misses_own_keys
        self._prompts = prompts
        # What the model did so far, and the results it got.
        self._steps: list[Message] = []
        self._context = context
        self._uses_other_notes = uses_other_notes
        self._reading_label = reading_label
        self._limits = limits
        self._on_end = on_end
        self._compute_seconds = 0.0
        self._usage = TokenUsage()
        # Content of the proposals made so far.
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
                # An answer that was given all the same is not for free.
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
                # Tool calls in a cut-off turn may be truncated, so none of them run.
                raise _Stopped(failures.STOPPED_EARLY[turn.stop_reason])
            if not turn.message.tool_calls:
                if not (self._proposed or self._has_spoken):
                    raise _Stopped(failures.NO_ANSWER)
                return

            tool_runs: list[_ToolRun] = []
            for position, call in enumerate(turn.message.tool_calls):
                # Tools may never await, so yield once per call for deadlines and other requests.
                await asyncio.sleep(0)
                tool_run = self._refuse(step, position, call) or await self._run_tool(step, call)
                if tool_run.requested_notes:
                    self._requested_notes = tool_run.requested_notes
                    return
                tool_runs.append(tool_run)
                for event in tool_run.events:
                    yield event
            self._is_marked_done |= any(run.completes_request for run in tool_runs)
            is_last_turn = self._is_marked_done or self._has_single_turn()
            if is_last_turn and all(run.is_proposal for run in tool_runs):
                return
            results = ToolResultsMessage(tuple(run.result for run in tool_runs))
            self._steps += [turn.message, results]
        raise _Stopped(failures.STEP_LIMIT)

    def _has_single_turn(self) -> bool:
        """Whether the service would refuse a second request, or keep the user waiting for it."""
        route = self._chain.pinned
        return route is not None and route.spec.prompt_form == "short"

    async def _model_turn(self, step: int) -> AsyncGenerator[AgentEvent | TurnFinished, None]:
        """Stream one model call as agent events, then the finished turn.

        There is no finished turn if the model became unreachable after marking the request as
        done. All that is missing then is its look back at its own results.
        """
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
        assert route is not None, "the chain pins a route before its first event"
        shown = model_for_route(route.spec) if route.model.id == FREE.id else None
        target = shown or route.model
        service = ALL_SERVICES[route.spec.account].label
        model = ModelRef(id=target.id, label=target.label, service=service)
        events: list[AgentEvent] = [RunStarted(run_id=self._id, model=model)]
        if route.uses_own_key:
            notice = failures.missing_abilities_notice(route)
        else:
            # Nobody should think that they pay for a run themselves when they do not.
            notice = failures.own_key_notice(self._chain.failures)
            if not notice and self._misses_own_keys:
                notice = failures.OWN_KEYS_UNREADABLE
        if notice:
            events.append(Activity(id=OWN_KEY_ACTIVITY, status="error", label=notice))
        if self._uses_other_notes and route.spec.prompt_form == "short":
            label = failures.NOTES_LEFT_OUT
            events.append(Activity(id=MISSING_NOTES_ACTIVITY, status="error", label=label))
        if route.spec.prompt_form in ("no-images", "text-only"):
            self._reading_label = "Reading the typed text"
        return [*events, self._reading("running")]

    def _reading(self, status: Literal["running", "done"]) -> Activity:
        return Activity(id="reading", status=status, label=self._reading_label)

    def _refuse(self, step: int, position: int, call: ToolCall) -> "_ToolRun | None":
        """The answer to a call that is beyond the limits of the run, which goes on without it."""
        max_calls = self._limits.tool_calls_per_turn
        if position >= max_calls:
            reply = (
                f"Skipped: only {max_calls} calls per turn. Repeat this one if it still matters."
            )
            return self._failed(step, call, reply, detail="Too many at once")
        is_out_of_time = self._compute_seconds >= self._limits.compute_seconds
        if is_out_of_time and self._tools.uses_math_engine(call.name):
            reply = (
                "The calculation time for this request is used up. Finish with the results you "
                "have, and tell the user in one sentence what is missing."
            )
            return self._failed(step, call, reply, detail="The calculation time is used up")
        if self._proposed and call.name == OpenNotes.name:
            # The question starts anew with the notes, and everything would be there twice.
            reply = "Too late: you already gave results. Finish with what you have."
            return self._failed(step, call, reply, detail="The answer has already begun")
        return None

    async def _run_tool(self, step: int, call: ToolCall) -> "_ToolRun":
        activity_id = _activity_id(step, call.id)
        started_at = time.monotonic()
        try:
            outcome = await self._tools.execute(call, self._context)
        except ToolInputError as error:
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

        events: list[AgentEvent] = [ProposalEvent(proposal=outcome.proposal), done]
        content = outcome.proposal.model_dump_json(exclude={"id"})
        if content in self._proposed:
            # Small models sometimes repeat a call just to mark it as done.
            events = [done]
        elif outcome.remark:
            events.insert(0, self._say(outcome.remark))
        self._proposed.add(content)
        return _ToolRun(
            result,
            tuple(events),
            is_proposal=True,
            completes_request=outcome.completes_request,
        )

    def _say(self, sentence: str) -> MessageDelta:
        """Something for the chat that came with a tool call, as a paragraph of its own."""
        text = f"\n\n{sentence}" if self._has_spoken else sentence
        self._has_spoken = True
        return MessageDelta(text=text)

    def _failed(self, step: int, call: ToolCall, reply: str, detail: str) -> "_ToolRun":
        activity = Activity(
            id=_activity_id(step, call.id),
            status="error",
            label=self._tools.running_label(call.name),
            detail=detail,
        )
        return _ToolRun(ToolResult(call.id, reply, is_error=True), (activity,))


@dataclass(frozen=True)
class _ToolRun:
    """One executed tool call: what the model reads of it, and what the user sees."""

    result: ToolResult
    events: tuple[AgentEvent, ...]
    is_proposal: bool = False
    completes_request: bool = False
    requested_notes: tuple[str, ...] = ()


class _Stopped(Exception):
    """Ends the run with an error the user should see."""

    def __init__(self, error: ErrorInfo) -> None:
        super().__init__(error.code)
        self.error = error


async def _until_deadline(events: AgentEvents, seconds: float) -> AgentEvents:
    """Pass `events` on, and stop the run when they take longer than `seconds` in total."""
    deadline = asyncio.get_running_loop().time() + seconds
    while True:
        try:
            # Around each step rather than the whole loop, because a timeout must not be active
            # while a generator is suspended: it would cancel whatever its consumer is doing.
            async with asyncio.timeout_at(deadline):
                event = await anext(events)
        except StopAsyncIteration:
            return
        except TimeoutError as error:
            raise _Stopped(failures.TIME_LIMIT) from error
        yield event


def _activity_id(step: int, call_id: str) -> str:
    """Providers only keep call ids unique within one turn."""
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
