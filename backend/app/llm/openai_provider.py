"""Any OpenAI-compatible Chat Completions endpoint (Adapter).

"Compatible" means something else to every service, and users can connect any of them. So a request
holds only what all of them know, and an answer may have an unexpected form.
"""

import json
import uuid
from collections.abc import AsyncGenerator, Iterable
from dataclasses import dataclass, field
from typing import Any

import openai
from openai.types import CompletionUsage
from openai.types.chat import ChatCompletionMessageParam, ChatCompletionToolParam
from openai.types.chat.chat_completion_chunk import ChoiceDelta, ChoiceDeltaToolCall

from app.llm.base import LLMError
from app.llm.types import (
    AssistantMessage,
    ImagePart,
    Message,
    ModelName,
    ModelRequest,
    StopReason,
    StreamEvent,
    StreamProgress,
    TextDelta,
    TextPart,
    TokenUsage,
    ToolCall,
    ToolCallStarted,
    ToolResultsMessage,
    ToolSpec,
    TurnFinished,
    TurnStarted,
    UserMessage,
)
from app.llm.visible_text import VisibleText

STOP_REASONS: dict[str | None, StopReason] = {
    "length": "max_tokens",
    "content_filter": "refusal",
}

# The SDK does not check what it receives, so an answer of another form ends in one of these.
UNEXPECTED_ANSWER = (ValueError, TypeError, AttributeError, LookupError, RecursionError)


# Guard against a hostile custom service flooding the runner or copying giant JSON strings.
MAX_TOOL_CALLS_PER_TURN = 100
MAX_TOOL_ARGUMENTS_CHARS = 1_000_000


@dataclass
class _PartialCall:
    """A tool call whose arguments are still arriving in fragments."""

    id: str
    name: str
    arguments_parts: list[str] = field(default_factory=list)
    arguments_len: int = 0


class OpenAICompatibleProvider:
    def __init__(self, client: openai.AsyncOpenAI, *, asks_for_usage: bool = False) -> None:
        """Some services refuse a request that asks for the number of tokens used."""
        self._client = client
        self._asks_for_usage = asks_for_usage

    async def stream(self, request: ModelRequest) -> AsyncGenerator[StreamEvent, None]:
        text: list[str] = []
        visible = VisibleText()
        calls: dict[int, _PartialCall] = {}
        finish_reason: str | None = None
        usage: CompletionUsage | None = None
        started = False
        try:
            async with await self._client.chat.completions.create(
                model=request.model,
                max_tokens=request.max_tokens or openai.omit,
                messages=_to_messages(request.system, request.messages),
                tools=[_to_tool(tool) for tool in request.tools] or openai.omit,
                reasoning_effort=request.effort or openai.omit,
                stream=True,
                stream_options={"include_usage": True} if self._asks_for_usage else openai.omit,
            ) as chunks:
                async for chunk in chunks:
                    if not started:
                        started = True
                        yield TurnStarted()
                    usage = chunk.usage or usage
                    if not chunk.choices:
                        continue
                    choice = chunk.choices[0]
                    finish_reason = choice.finish_reason or finish_reason
                    if answer := visible.add(choice.delta.content or ""):
                        text.append(answer)
                        yield TextDelta(answer)
                    new_calls = [_collect(calls, f) for f in choice.delta.tool_calls or []]
                    for call in filter(None, new_calls):
                        yield ToolCallStarted(call.id, call.name)
                    if _is_at_work(choice.delta):
                        yield StreamProgress()
        except openai.APIError as error:
            raise _to_llm_error(error) from error
        except UNEXPECTED_ANSWER as error:
            raise LLMError("unavailable") from error
        if finish_reason is None:
            raise LLMError("unavailable")
        if rest := visible.finish():
            text.append(rest)
            yield TextDelta(rest)

        tool_calls = tuple(
            ToolCall(c.id, c.name, "".join(c.arguments_parts) or "{}") for c in calls.values()
        )
        yield TurnFinished(
            message=AssistantMessage(text="".join(text), tool_calls=tool_calls),
            # Some servers report "stop" even when the turn ended in tool calls.
            stop_reason=STOP_REASONS.get(finish_reason, "tool_calls" if tool_calls else "end"),
            usage=TokenUsage(
                input_tokens=usage.prompt_tokens if usage else 0,
                output_tokens=usage.completion_tokens if usage else 0,
            ),
        )

    async def list_models(self) -> list[ModelName]:
        try:
            return _read_model_list(await self._client.get("/models", cast_to=object))
        except openai.APIError as error:
            raise _to_llm_error(error) from error
        except UNEXPECTED_ANSWER as error:
            raise LLMError("unavailable") from error


def _read_model_list(answer: Any) -> list[ModelName]:
    names = []
    for model in answer["data"]:
        # Google puts "models/" in front, and accepts the name without it.
        model_id = str(model["id"]).removeprefix("models/")
        names.append(ModelName(model_id, str(model.get("name") or model_id)))
    return names


def _is_at_work(delta: ChoiceDelta) -> bool:
    """Whether the model wrote anything: words, thoughts or a part of a tool call.

    A service that only accepted the request sends empty deltas. Thoughts have no standard field.
    """
    extra = delta.model_extra or {}
    thoughts = extra.get("reasoning") or extra.get("reasoning_content")
    return bool(delta.content or delta.tool_calls or thoughts)


def _collect(calls: dict[int, _PartialCall], fragment: ChoiceDeltaToolCall) -> _PartialCall | None:
    """Merge a fragment into `calls`. Returns the call when this fragment is its first."""
    function = fragment.function
    call = calls.get(fragment.index)
    is_new = call is None
    if call is None:
        if len(calls) >= MAX_TOOL_CALLS_PER_TURN:
            raise LLMError("unavailable")
        call = calls[fragment.index] = _PartialCall(
            id=fragment.id or f"call_{uuid.uuid4().hex}",
            name=(function.name if function else None) or "",
        )
    if function and function.arguments:
        call.arguments_len += len(function.arguments)
        if call.arguments_len > MAX_TOOL_ARGUMENTS_CHARS:
            raise LLMError("unavailable")
        call.arguments_parts.append(function.arguments)
    return call if is_new else None


def _to_llm_error(error: openai.APIError) -> LLMError:
    if isinstance(error, openai.APIStatusError):
        return LLMError.from_response(error.status_code, error.response.headers)
    # An error sent inside a 200 stream. OpenRouter puts the upstream status in `code`.
    status = error.body.get("code") if isinstance(error.body, dict) else None
    return LLMError.from_response(status) if isinstance(status, int) else LLMError("unavailable")


def _to_tool(tool: ToolSpec) -> ChatCompletionToolParam:
    return {
        "type": "function",
        "function": {
            "name": tool.name,
            "description": tool.description,
            "parameters": tool.input_schema,
        },
    }


def _to_messages(system: str, messages: Iterable[Message]) -> list[ChatCompletionMessageParam]:
    params: list[ChatCompletionMessageParam] = [{"role": "system", "content": system}]
    for message in messages:
        match message:
            case UserMessage(parts):
                params.append({"role": "user", "content": _to_content(parts)})
            case AssistantMessage(text=text, tool_calls=calls):
                params.append(_to_assistant(text, calls))
            case ToolResultsMessage(results):
                params += [
                    {"role": "tool", "tool_call_id": result.call_id, "content": result.content}
                    for result in results
                ]
    return params


def _to_assistant(text: str, calls: tuple[ToolCall, ...]) -> ChatCompletionMessageParam:
    if not calls:
        return {"role": "assistant", "content": text}
    return {
        "role": "assistant",
        "content": text,
        "tool_calls": [
            {
                "id": call.id,
                "type": "function",
                "function": {"name": call.name, "arguments": _valid_json(call.arguments_json)},
            }
            for call in calls
        ],
    }


def _valid_json(arguments: str) -> str:
    """Servers parse replayed arguments, so a broken call must not be sent back verbatim."""
    try:
        json.loads(arguments)
    except ValueError:
        return "{}"
    return arguments


def _to_content(parts: tuple[TextPart | ImagePart, ...]) -> Any:
    """Plain text where it will do: services for text models may accept nothing else."""
    if any(isinstance(part, ImagePart) for part in parts):
        return [_to_part(part) for part in parts]
    return "\n\n".join(part.text for part in parts if isinstance(part, TextPart))


def _to_part(part: TextPart | ImagePart) -> Any:
    match part:
        case TextPart(text):
            return {"type": "text", "text": text}
        case ImagePart(media_type, data):
            url = f"data:{media_type};base64,{data}"
            return {"type": "image_url", "image_url": {"url": url}}
