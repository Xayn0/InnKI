"""Stand-ins for what lies outside this server (AI providers, the math engine), and builders."""

import base64
import json
from collections.abc import AsyncGenerator, Sequence
from typing import Any

from app.agent.protocol import AgentRunRequest
from app.llm.base import LLMError
from app.llm.catalog import CatalogModel, RouteSpec
from app.llm.chain import FallbackChain, Route
from app.llm.types import (
    AssistantMessage,
    Message,
    ModelRequest,
    Prompt,
    PromptForm,
    StopReason,
    StreamEvent,
    TextDelta,
    TokenUsage,
    ToolCall,
    ToolCallStarted,
    ToolSpec,
    TurnFinished,
    TurnStarted,
)
from app.sandbox import ComputeResult, PlotSeriesData, SandboxError

Turn = Sequence[StreamEvent | LLMError]


def turn(
    text: str = "",
    calls: Sequence[tuple[str, dict[str, Any] | str]] = (),
    stop_reason: StopReason | None = None,
    raw: Any = None,
) -> Turn:
    """What a provider streams for one model turn. A call is (tool name, arguments)."""
    tool_calls = tuple(
        ToolCall(f"call-{i}", name, args if isinstance(args, str) else json.dumps(args))
        for i, (name, args) in enumerate(calls)
    )
    return [
        TurnStarted(),
        *([TextDelta(text)] if text else []),
        *(ToolCallStarted(call.id, call.name) for call in tool_calls),
        TurnFinished(
            AssistantMessage(text, tool_calls, raw),
            stop_reason or ("tool_calls" if tool_calls else "end"),
            TokenUsage(input_tokens=100, output_tokens=10),
        ),
    ]


class ScriptedProvider:
    """Plays one scripted turn per call and records the requests it received."""

    def __init__(self, *turns: Turn) -> None:
        self._turns = list(turns)
        self.requests: list[ModelRequest] = []
        self.closed_early = False

    async def stream(self, request: ModelRequest) -> AsyncGenerator[StreamEvent, None]:
        self.requests.append(request)
        try:
            for item in self._turns.pop(0):
                if isinstance(item, LLMError):
                    raise item
                yield item
        except GeneratorExit:
            self.closed_early = True
            raise


def prompts(*messages: Message, tools: Sequence[ToolSpec] = ()) -> dict[PromptForm, Prompt]:
    """The same prompt for every route."""
    prompt = Prompt("Be exact.", tuple(tools), messages)
    return {"full": prompt, "short": prompt}


def chain_of(
    *providers: ScriptedProvider, own_key: bool = False, prompt_form: PromptForm = "full"
) -> FallbackChain:
    """A chain with one route per provider, on models named model-0, model-1, ..."""
    routes = []
    for i, provider in enumerate(providers):
        spec = RouteSpec("openrouter", f"free-model-{i}", prompt_form=prompt_form)
        model = CatalogModel(f"model-{i}", f"Model {i}", "fast", (spec,))
        routes.append(Route(model, spec, provider, uses_own_key=own_key and i == 0))
    return FallbackChain(routes)


class FakeMathEngine:
    COMPUTE_REFERENCE = "Allowed: powerset(s)."

    async def run_compute(self, expression: str, *, timeout_s: float = 5.0) -> ComputeResult:
        if expression == "2 + 2":
            return ComputeResult(ok=True, text="4", latex="4", error=None)
        return ComputeResult(ok=False, text="", latex=None, error="unknown name 'foo'")

    async def sample_functions(
        self,
        expressions: list[str],
        x_min: float,
        x_max: float,
        *,
        samples: int = 200,
        timeout_s: float = 5.0,
    ) -> list[PlotSeriesData]:
        if "foo" in expressions:
            raise SandboxError("unknown name 'foo'")
        return [
            PlotSeriesData(label=expression, points=[(x_min, 0.0), (0.0, None), (x_max, 1.0)])
            for expression in expressions
        ]


PNG_BASE64 = base64.b64encode(b"\x89PNG\r\n\x1a\n fake pixels").decode()


SNAPSHOT = {
    "imageBase64": PNG_BASE64,
    "mediaType": "image/png",
    "widthPx": 1200,
    "heightPx": 800,
}


def run_payload(**overrides: Any) -> dict[str, Any]:
    """A valid request as the client sends it: one handwritten region and one block, both in view.

    Without a `version`, it is one of the first apps.
    """
    canvas = {
        "documentTitle": "Homework",
        "focus": "viewport",
        "snapshot": {**SNAPSHOT},
        "regions": [
            {
                "id": "ink-1",
                "kind": "ink",
                "rect": {"x": 100, "y": 100, "width": 300, "height": 200},
                "selected": False,
            },
            {
                "id": "block-7",
                "kind": "block",
                "rect": {"x": 600, "y": 100, "width": 200, "height": 100},
                "selected": False,
                "content": "$x = 2$",
            },
        ],
        **overrides.pop("canvas", {}),
    }
    return {
        "instruction": "List all subsets",
        "mode": "agent",
        "model": "auto",
        "history": [],
        "canvas": canvas,
        **overrides,
    }


def run_request(**overrides: Any) -> AgentRunRequest:
    return AgentRunRequest.model_validate(run_payload(**overrides))


def document_canvas() -> dict[str, Any]:
    """The canvas of a document in three images. The user sees the first."""
    return {
        "snapshot": {**SNAPSHOT},
        "moreSnapshots": [{**SNAPSHOT, "widthPx": 700}, {**SNAPSHOT, "widthPx": 800}],
        "regions": [
            region("ink-1", image=0, x=100),
            region("block-2", image=1, x=500, kind="block", content="$y = 1$"),
            region("ink-3", image=1, x=20),
        ],
    }


def attached_note(**fields: Any) -> dict[str, Any]:
    """Another document of the user that goes along with the question."""
    return {"title": "Lecture 4", "kind": "draft", "snapshots": [{**SNAPSHOT}], **fields}


def divided_canvas() -> dict[str, Any]:
    """A page in two sections, with two regions in the first one."""
    rect = {"x": 100, "y": 100, "width": 200, "height": 150}
    return {
        "regions": [
            region("ink-1", image=0, x=100),
            region("ink-2", image=0, x=400),
            region("ink-3", image=0, x=900),
        ],
        "sections": [
            {"id": "section-1", "rect": rect, "regionIds": ["ink-1", "ink-2"], "freeRight": 80},
            {"id": "section-2", "rect": rect, "regionIds": ["ink-3"], "freeBelow": 0},
        ],
    }


def region(id_: str, *, image: int, x: float, kind: str = "ink", **fields: Any) -> dict[str, Any]:
    rect = {"x": x, "y": 100, "width": 200, "height": 50}
    return {"id": id_, "kind": kind, "image": image, "rect": rect, **fields}
