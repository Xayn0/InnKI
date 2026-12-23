"""Provider-neutral conversation types. Provider adapters translate these to and from each API."""

from dataclasses import dataclass, field
from typing import Any, Literal

Effort = Literal["low", "medium", "high"]
StopReason = Literal["end", "tool_calls", "max_tokens", "refusal"]


# ---------------------------------------- Messages ----------------------------------------------


@dataclass(frozen=True)
class TextPart:
    text: str


@dataclass(frozen=True)
class ImagePart:
    media_type: str
    base64_data: str = field(repr=False)


@dataclass(frozen=True)
class UserMessage:
    parts: tuple[TextPart | ImagePart, ...]


@dataclass(frozen=True)
class ToolCall:
    id: str
    name: str
    # Kept as JSON text: models do produce broken JSON, and the tool layer reports that back to
    # them the same way it reports any other invalid argument.
    arguments_json: str


@dataclass(frozen=True)
class AssistantMessage:
    text: str
    tool_calls: tuple[ToolCall, ...] = ()
    # The provider's own form of this message. Its adapter replays it unchanged, because Claude
    # rejects a tool loop whose thinking blocks were altered. Other code must not look inside.
    raw: Any = field(default=None, repr=False)


@dataclass(frozen=True)
class ToolResult:
    call_id: str
    content: str
    is_error: bool = False


@dataclass(frozen=True)
class ToolResultsMessage:
    results: tuple[ToolResult, ...]


Message = UserMessage | AssistantMessage | ToolResultsMessage


@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str
    input_schema: dict[str, Any]


# What a model gets to read. Free services limit how much, and some models have no vision, no tools
# or neither ("text-only").
PromptForm = Literal["full", "short", "no-images", "no-tools", "text-only"]


@dataclass(frozen=True)
class Prompt:
    """How every model call of a run begins. The messages of its later steps follow."""

    system: str
    tools: tuple[ToolSpec, ...]
    messages: tuple[Message, ...]


@dataclass(frozen=True)
class ModelRequest:
    """One model call. `model`, `max_tokens` and `effort` come from the route that is used."""

    model: str
    # None leaves it to the service.
    max_tokens: int | None
    effort: Effort | None
    system: str
    messages: tuple[Message, ...]
    tools: tuple[ToolSpec, ...]


@dataclass(frozen=True)
class ModelName:
    """A model as its service lists it."""

    id: str
    label: str


# ---------------------------------------- Stream events -----------------------------------------


@dataclass(frozen=True)
class TokenUsage:
    input_tokens: int = 0
    output_tokens: int = 0
    # The parts of `input_tokens` that went through the provider's prompt cache at another price.
    cache_write_tokens: int = 0
    cache_read_tokens: int = 0

    def __add__(self, other: "TokenUsage") -> "TokenUsage":
        return TokenUsage(
            self.input_tokens + other.input_tokens,
            self.output_tokens + other.output_tokens,
            self.cache_write_tokens + other.cache_write_tokens,
            self.cache_read_tokens + other.cache_read_tokens,
        )


@dataclass(frozen=True)
class Waiting:
    """The provider is busy. The turn goes on after this pause. Comes from the fallback chain."""

    seconds: float


@dataclass(frozen=True)
class TurnStarted:
    """The provider accepted the request. Always the first event of its stream.

    The fallback chain passes it on only once the model writes, because until then another one may
    take its place.
    """


@dataclass(frozen=True)
class StreamProgress:
    """The model is at work on thoughts or tool arguments. Ends at the fallback chain."""


@dataclass(frozen=True)
class TextDelta:
    text: str


@dataclass(frozen=True)
class ToolCallStarted:
    """The model began writing a tool call. Its arguments follow in TurnFinished."""

    id: str
    name: str


@dataclass(frozen=True)
class TurnFinished:
    """Always the last event of a successful stream."""

    message: AssistantMessage
    stop_reason: StopReason
    usage: TokenUsage


StreamEvent = TurnStarted | StreamProgress | TextDelta | ToolCallStarted | TurnFinished
