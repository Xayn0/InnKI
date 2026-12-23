"""The agent loop: call the model, run the tools it asks for, repeat until it is done.

A run ends when a turn has no tool calls, or when all of its calls became proposals and the model
marked the request as done. Asking it once more would cost the user time, and a free model a good
part of its small quota, only to hear "Done."
"""

import logging
import time
import uuid
from collections.abc import AsyncGenerator, Mapping
from contextlib import aclosing
from dataclasses import dataclass
from typing import Literal

from app.agent import failures
from app.agent.context import build_messages
from app.agent.prompts import SYSTEM_PROMPTS
from app.agent.protocol import (
    Activity,
    AgentEvent,
    AgentMode,
    AgentRunRequest,
    ErrorInfo,
    MessageDelta,
    ModelRef,
    ProposalEvent,
    RunCompleted,
    RunFailed,
    RunStarted,
    Usage,
)
from app.agent.regions import RegionIndex
from app.agent.tools.base import ToolInputError
from app.agent.tools.registry import ToolRegistry
from app.core.durations import describe_seconds
from app.llm.base import LLMError
from app.llm.chain import FallbackChain, NoRouteAvailable
from app.llm.types import (
    Message,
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


class AgentRunner:
    def __init__(self, registries: Mapping[AgentMode, ToolRegistry], max_steps: int) -> None:
        self._registries = registries
        self._max_steps = max_steps

    def start(self, request: AgentRunRequest, chain: FallbackChain) -> AgentEvents:
        """Check the request now (raises InvalidRequest) and return the run's event stream.

        The stream starts with `run.started` and ends with `run.completed` or `run.failed`. While
        no model has started yet, the only events are waiting notices and a final `run.failed`.
        Closing it stops all work.
        """
        run = _Run(
            tools=self._registries[request.mode],
            chain=chain,
            system=SYSTEM_PROMPTS[request.mode],
            messages=list(build_messages(request)),
            regions=RegionIndex(request.canvas),
            reading_label=_reading_label(request),
        )
        return run.events(self._max_steps)


class _Run:
    """State of one run."""

    def __init__(
        self,
        *,
        tools: ToolRegistry,
        chain: FallbackChain,
        system: str,
        messages: list[Message],
        regions: RegionIndex,
        reading_label: str,
    ) -> None:
        self._id = f"run-{uuid.uuid4().hex[:12]}"
        self._tools = tools
        self._chain = chain
        self._system = system
        self._messages = messages
        self._regions = regions
        self._reading_label = reading_label
        self._usage = TokenUsage()
        # Content of the proposals made so far.
        self._proposed: set[str] = set()
        self._has_started = False
        self._has_spoken = False
        self._is_marked_done = False

    async def events(self, max_steps: int) -> AgentEvents:
        started_at = time.monotonic()
        outcome = "cancelled"
        try:
            async with aclosing(self._loop(max_steps)) as events:
                async for event in events:
                    yield event
            outcome = "completed"
            yield RunCompleted(
                usage=Usage(
                    input_tokens=self._usage.input_tokens, output_tokens=self._usage.output_tokens
                )
            )
        except _Stopped as stop:
            outcome = stop.error.code
            yield RunFailed(error=stop.error)
        except Exception:
            outcome = failures.INTERNAL.code
            logger.exception("Run %s crashed", self._id)
            yield RunFailed(error=failures.INTERNAL)
        finally:
            route = self._chain.pinned
            logger.info(
                "Run %s %s: model=%s tokens=%d+%d seconds=%.1f",
                self._id,
                outcome,
                route.spec.model if route else None,
                self._usage.input_tokens,
                self._usage.output_tokens,
                time.monotonic() - started_at,
            )

    async def _loop(self, max_steps: int) -> AgentEvents:
        for step in range(max_steps):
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
            for call in turn.message.tool_calls:
                tool_run = await self._run_tool(step, call)
                tool_runs.append(tool_run)
                for event in tool_run.events:
                    yield event
            self._is_marked_done |= any(run.completes_request for run in tool_runs)
            if self._is_marked_done and all(run.is_proposal for run in tool_runs):
                return
            results = ToolResultsMessage(tuple(run.result for run in tool_runs))
            self._messages += [turn.message, results]
        raise _Stopped(failures.STEP_LIMIT)

    async def _model_turn(self, step: int) -> AsyncGenerator[AgentEvent | TurnFinished, None]:
        """Stream one model call as agent events, then the finished turn.

        There is no finished turn if the model became unreachable after marking the request as
        done. All that is missing then is its look back at its own results.
        """
        is_reading = step == 0
        waiting: Waiting | None = None
        stream = self._chain.stream(self._system, self._messages, self._tools.specs)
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
            raise _Stopped(failures.explain_interruption(error)) from error

    def _opening_events(self) -> list[AgentEvent]:
        route = self._chain.pinned
        assert route is not None, "the chain pins a route before its first event"
        model = ModelRef(id=route.model.id, label=route.model.label)
        events: list[AgentEvent] = [RunStarted(run_id=self._id, model=model)]
        notice = None if route.uses_own_key else failures.own_key_notice(self._chain.failures)
        if notice:
            events.append(Activity(id="own-key", status="error", label=notice))
        return [*events, self._reading("running")]

    def _reading(self, status: Literal["running", "done"]) -> Activity:
        return Activity(id="reading", status=status, label=self._reading_label)

    async def _run_tool(self, step: int, call: ToolCall) -> "_ToolRun":
        activity_id = _activity_id(step, call.id)
        try:
            outcome = await self._tools.execute(call, self._regions)
        except ToolInputError as error:
            label = self._tools.running_label(call.name)
            retry = Activity(id=activity_id, status="error", label=label, detail="Trying again")
            return _ToolRun(ToolResult(call.id, str(error), is_error=True), (retry,))

        result = ToolResult(call.id, outcome.reply)
        done = Activity(id=activity_id, status="done", label=outcome.label, detail=outcome.detail)
        if outcome.proposal is None:
            return _ToolRun(result, (done,))

        events: list[AgentEvent] = [ProposalEvent(proposal=outcome.proposal), done]
        content = outcome.proposal.model_dump_json(exclude={"id"})
        if content in self._proposed:
            # Small models sometimes repeat a call just to mark it as done.
            events = [done]
        self._proposed.add(content)
        return _ToolRun(
            result,
            tuple(events),
            is_proposal=True,
            completes_request=outcome.completes_request,
        )


@dataclass(frozen=True)
class _ToolRun:
    """One executed tool call: what the model reads of it, and what the user sees."""

    result: ToolResult
    events: tuple[AgentEvent, ...]
    is_proposal: bool = False
    completes_request: bool = False


class _Stopped(Exception):
    """Ends the run with an error the user should see."""

    def __init__(self, error: ErrorInfo) -> None:
        super().__init__(error.code)
        self.error = error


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
