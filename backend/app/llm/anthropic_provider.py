"""Claude through the official SDK (Adapter).

Serves both the Anthropic API and OpenRouter's Anthropic-compatible endpoint; only the client's
base URL and key differ. Behavior of current Claude models that shapes this file:

- Thinking is always on, so depth is controlled with `effort` alone.
- Thinking blocks must be sent back unchanged between tool steps (see AssistantMessage.raw).
- Forcing a tool returns 400, so `tool_choice` keeps its default (auto) and the prompt steers.
- Notes longer than a sentence or two before a tool call arrive as thinking, whose text is not
  returned. The prompt asks for one short sentence, which arrives as text.
"""

import json
from collections.abc import AsyncGenerator, Iterable
from typing import Any

import anthropic
from anthropic.types import (
    ContentBlockParam,
    MessageParam,
    TextBlockParam,
    ToolParam,
)
from anthropic.types import Message as ClaudeMessage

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

CACHE_BREAKPOINT: Any = {"type": "ephemeral"}
# This API has no default of its own.
DEFAULT_MAX_TOKENS = 16_000

STOP_REASONS: dict[str | None, StopReason] = {
    "end_turn": "end",
    "stop_sequence": "end",
    "tool_use": "tool_calls",
    "max_tokens": "max_tokens",
    "model_context_window_exceeded": "max_tokens",
    "refusal": "refusal",
}

# An error inside a started stream still has HTTP status 200, so its type has to tell what it is.
STATUS_FOR_ERROR_TYPE: dict[str | None, int] = {
    "billing_error": 402,
    "rate_limit_error": 429,
    "api_error": 500,
    "timeout_error": 504,
    "overloaded_error": 529,
}


class AnthropicProvider:
    def __init__(self, client: anthropic.AsyncAnthropic) -> None:
        self._client = client

    async def stream(self, request: ModelRequest) -> AsyncGenerator[StreamEvent, None]:
        # The system prompt and tools are the same for every run, so they are cached separately
        # from the conversation, which grows by one breakpoint per step.
        system: TextBlockParam = {
            "type": "text",
            "text": request.system,
            "cache_control": CACHE_BREAKPOINT,
        }
        is_complete = False
        try:
            async with self._client.messages.stream(
                model=request.model,
                max_tokens=request.max_tokens or DEFAULT_MAX_TOKENS,
                system=[system],
                messages=_to_messages(request.messages),
                tools=[_to_tool(tool) for tool in request.tools],
                output_config={"effort": request.effort} if request.effort else anthropic.omit,
            ) as stream:
                async for event in stream:
                    if event.type == "message_start":
                        yield TurnStarted()
                    elif event.type == "text":
                        yield TextDelta(event.text)
                    elif event.type == "content_block_start":
                        block = event.content_block
                        if block.type == "tool_use":
                            yield ToolCallStarted(block.id, block.name)
                        else:
                            yield StreamProgress()
                    elif event.type in ("thinking", "input_json"):
                        yield StreamProgress()
                    elif event.type == "message_stop":
                        is_complete = True
                if not is_complete:
                    raise LLMError("unavailable")
                yield _finish(await stream.get_final_message())
        except anthropic.APIError as error:
            raise _to_llm_error(error) from error

    async def list_models(self) -> list[ModelName]:
        try:
            page = await self._client.models.list(limit=1000)
        except anthropic.APIError as error:
            raise _to_llm_error(error) from error
        return [ModelName(model.id, model.display_name) for model in page.data]


def _to_llm_error(error: anthropic.APIError) -> LLMError:
    if isinstance(error, anthropic.EnforcedSpendLimitReachedError):
        # Also a 429, but it lasts until the account's next billing period.
        return LLMError("no_credit", error.status_code)
    if isinstance(error, anthropic.APIStatusError):
        status = STATUS_FOR_ERROR_TYPE.get(error.type, error.status_code)
        return LLMError.from_response(status, error.response.headers)
    return LLMError("unavailable")


def _finish(message: ClaudeMessage) -> TurnFinished:
    usage = message.usage
    cache_write_tokens = usage.cache_creation_input_tokens or 0
    cache_read_tokens = usage.cache_read_input_tokens or 0
    return TurnFinished(
        message=AssistantMessage(
            text="".join(block.text for block in message.content if block.type == "text"),
            tool_calls=tuple(
                ToolCall(block.id, block.name, json.dumps(block.input))
                for block in message.content
                if block.type == "tool_use"
            ),
            raw=message.content,
        ),
        stop_reason=STOP_REASONS.get(message.stop_reason, "end"),
        usage=TokenUsage(
            input_tokens=usage.input_tokens + cache_write_tokens + cache_read_tokens,
            output_tokens=usage.output_tokens,
            cache_write_tokens=cache_write_tokens,
            cache_read_tokens=cache_read_tokens,
        ),
    )


def _to_tool(tool: ToolSpec) -> ToolParam:
    return {
        "name": tool.name,
        "description": tool.description,
        "input_schema": tool.input_schema,
    }


def _to_messages(messages: Iterable[Message]) -> list[MessageParam]:
    params = [_to_message(message) for message in messages]
    # The last message is always ours (a user turn or tool results), built just now as dicts.
    last_content: Any = params[-1]["content"]
    last_content[-1]["cache_control"] = CACHE_BREAKPOINT
    return params


def _to_message(message: Message) -> MessageParam:
    match message:
        case UserMessage(parts):
            return {"role": "user", "content": [_to_part(part) for part in parts]}
        case AssistantMessage(text=text, raw=raw):
            return {"role": "assistant", "content": raw if raw is not None else text}
        case ToolResultsMessage(results):
            return {
                "role": "user",
                "content": [
                    {
                        "type": "tool_result",
                        "tool_use_id": result.call_id,
                        "content": result.content,
                        "is_error": result.is_error,
                    }
                    for result in results
                ],
            }


def _to_part(part: TextPart | ImagePart) -> ContentBlockParam:
    match part:
        case TextPart(text):
            return {"type": "text", "text": text}
        case ImagePart(media_type, data):
            source: Any = {"type": "base64", "media_type": media_type, "data": data}
            return {"type": "image", "source": source}
