"""Any OpenAI-compatible Chat Completions endpoint (Adapter). Used for the free vision models."""

import json
import uuid
from collections.abc import AsyncGenerator, Iterable
from dataclasses import dataclass
from typing import Any

import openai
from openai.types import CompletionUsage
from openai.types.chat import ChatCompletionMessageParam, ChatCompletionToolParam
from openai.types.chat.chat_completion_chunk import ChoiceDeltaToolCall

from app.llm.base import LLMError
from app.llm.types import (
    AssistantMessage,
    ImagePart,
    Message,
    ModelRequest,
    StopReason,
    StreamEvent,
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

STOP_REASONS: dict[str | None, StopReason] = {
    "length": "max_tokens",
    "content_filter": "refusal",
}


@dataclass
class _PartialCall:
    """A tool call whose arguments are still arriving in fragments."""

    id: str
    name: str
    arguments: str = ""


class OpenAICompatibleProvider:
    def __init__(self, client: openai.AsyncOpenAI) -> None:
        self._client = client

    async def stream(self, request: ModelRequest) -> AsyncGenerator[StreamEvent, None]:
        text: list[str] = []
        calls: dict[int, _PartialCall] = {}
        finish_reason: str | None = None
        usage: CompletionUsage | None = None
        started = False
        try:
            async with await self._client.chat.completions.create(
                model=request.model,
                max_tokens=request.max_tokens,
                messages=_to_messages(request.system, request.messages),
                tools=[_to_tool(tool) for tool in request.tools] or openai.omit,
                reasoning_effort=request.effort or openai.omit,
                stream=True,
                stream_options={"include_usage": True},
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
                    if choice.delta.content:
                        text.append(choice.delta.content)
                        yield TextDelta(choice.delta.content)
                    for fragment in choice.delta.tool_calls or []:
                        call = _collect(calls, fragment)
                        if call is not None:
                            yield ToolCallStarted(call.id, call.name)
        except openai.APIStatusError as error:
            raise LLMError.from_response(error.status_code, error.response.headers) from error
        except openai.APIConnectionError as error:
            raise LLMError("unavailable") from error
        except openai.APIError as error:
            # An error sent inside a 200 stream. OpenRouter puts the upstream status in `code`.
            raise _from_stream_error(error) from error
        if finish_reason is None:
            raise LLMError("unavailable")

        tool_calls = tuple(ToolCall(c.id, c.name, c.arguments or "{}") for c in calls.values())
        yield TurnFinished(
            message=AssistantMessage(text="".join(text), tool_calls=tool_calls),
            # Some servers report "stop" even when the turn ended in tool calls.
            stop_reason=STOP_REASONS.get(finish_reason, "tool_calls" if tool_calls else "end"),
            usage=TokenUsage(
                input_tokens=usage.prompt_tokens if usage else 0,
                output_tokens=usage.completion_tokens if usage else 0,
            ),
        )


def _collect(calls: dict[int, _PartialCall], fragment: ChoiceDeltaToolCall) -> _PartialCall | None:
    """Merge a fragment into `calls`. Returns the call when this fragment is its first."""
    function = fragment.function
    call = calls.get(fragment.index)
    is_new = call is None
    if call is None:
        call = calls[fragment.index] = _PartialCall(
            id=fragment.id or f"call_{uuid.uuid4().hex}",
            name=(function.name if function else None) or "",
        )
    if function and function.arguments:
        call.arguments += function.arguments
    return call if is_new else None


def _from_stream_error(error: openai.APIError) -> LLMError:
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
                params.append({"role": "user", "content": [_to_part(part) for part in parts]})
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


def _to_part(part: TextPart | ImagePart) -> Any:
    match part:
        case TextPart(text):
            return {"type": "text", "text": text}
        case ImagePart(media_type, data):
            url = f"data:{media_type};base64,{data}"
            return {"type": "image_url", "image_url": {"url": url}}
