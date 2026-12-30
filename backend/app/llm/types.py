from dataclasses import dataclass, field
from typing import Any, Literal

Effort = Literal["low", "medium", "high"]
StopReason = Literal["end", "tool_calls", "max_tokens", "refusal"]
PromptForm = Literal["full", "no-images", "no-tools", "text-only"]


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
    arguments_json: str


@dataclass(frozen=True)
class AssistantMessage:
    text: str
    tool_calls: tuple[ToolCall, ...] = ()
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


@dataclass(frozen=True)
class Prompt:
    system: str
    tools: tuple[ToolSpec, ...]
    messages: tuple[Message, ...]
    json_mode: bool = False


@dataclass(frozen=True)
class ModelRequest:
    model: str
    max_tokens: int | None
    effort: Effort | None
    system: str
    messages: tuple[Message, ...]
    tools: tuple[ToolSpec, ...]
    json_mode: bool = False


@dataclass(frozen=True)
class ModelName:
    id: str
    label: str


@dataclass(frozen=True)
class TokenUsage:
    input_tokens: int = 0
    output_tokens: int = 0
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
    seconds: float


@dataclass(frozen=True)
class TurnStarted:
    pass


@dataclass(frozen=True)
class StreamProgress:
    pass


@dataclass(frozen=True)
class TextDelta:
    text: str


@dataclass(frozen=True)
class ToolCallStarted:
    id: str
    name: str


@dataclass(frozen=True)
class TurnFinished:
    message: AssistantMessage
    stop_reason: StopReason
    usage: TokenUsage


StreamEvent = TurnStarted | StreamProgress | TextDelta | ToolCallStarted | TurnFinished
