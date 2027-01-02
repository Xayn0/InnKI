import asyncio
import json
from collections.abc import Callable

import anthropic
import httpx2
import pytest

from app.agent.protocol import ProposalEvent, RunCompleted
from app.agent.runner import AgentRunner, RunLimits
from app.agent.tools.registry import create_registries
from app.llm.accounts import CLOUDFLARE_URL, Account, AccountKey
from app.llm.base import LLMError
from app.llm.budget import DailyBudget
from app.llm.chain import FallbackChain
from app.llm.gateway import ModelGateway
from app.llm.types import (
    ImagePart,
    Message,
    ModelRequest,
    StreamEvent,
    StreamProgress,
    TextDelta,
    TextPart,
    TokenUsage,
    ToolCallStarted,
    ToolResult,
    ToolResultsMessage,
    ToolSpec,
    TurnFinished,
    TurnStarted,
    UserMessage,
)
from tests.fakes import FakeMathEngine, document_canvas, prompts, run_request

QUESTION = UserMessage((ImagePart("image/png", "aW1n"), TextPart("Request: add")))
TOOL = ToolSpec("compute", "Computes.", {"type": "object", "properties": {}})


class Upstream:
    def __init__(self, *responses: httpx2.Response) -> None:
        self._responses = list(responses)
        self.requests: list[httpx2.Request] = []

    def chain(self, model_id: str, account: Account) -> FallbackChain:
        transport = httpx2.MockTransport(self._answer)
        http = anthropic.DefaultAsyncHttpxClient(transport=transport)
        gateway = ModelGateway({}, DailyBudget(0), http)
        return gateway.open_chain(model_id, {account: AccountKey("secret-key")})

    def body(self, index: int) -> dict:
        return json.loads(self.requests[index].content)

    def _answer(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(request)
        return self._responses.pop(0)


async def collect(chain: FallbackChain, messages: list[Message]) -> list[StreamEvent]:
    return [event async for event in chain.stream(prompts(*messages, tools=[TOOL]))]


THINKING = {"type": "thinking", "thinking": "", "signature": "sig-abc"}


def sse(*events: dict) -> httpx2.Response:
    body = "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events)
    return httpx2.Response(200, headers={"content-type": "text/event-stream"}, text=body)


def claude_stream(
    tool: str = "compute", arguments: str = '{"expression": "1 + 1"}'
) -> httpx2.Response:
    message = {
        "id": "msg_1",
        "type": "message",
        "role": "assistant",
        "model": "claude",
        "content": [],
        "stop_reason": None,
        "stop_sequence": None,
        "usage": {"input_tokens": 5, "cache_read_input_tokens": 90, "output_tokens": 1},
    }
    tool_use = {"type": "tool_use", "id": "toolu_1", "name": tool, "input": {}}
    middle = len(arguments) // 2
    fragments = [arguments[:middle], arguments[middle:]]
    return sse(
        {"type": "message_start", "message": message},
        {"type": "content_block_start", "index": 0, "content_block": {**THINKING, "signature": ""}},
        {
            "type": "content_block_delta",
            "index": 0,
            "delta": {"type": "signature_delta", "signature": "sig-abc"},
        },
        {"type": "content_block_stop", "index": 0},
        {"type": "content_block_start", "index": 1, "content_block": {"type": "text", "text": ""}},
        {
            "type": "content_block_delta",
            "index": 1,
            "delta": {"type": "text_delta", "text": "One moment."},
        },
        {"type": "content_block_stop", "index": 1},
        {"type": "content_block_start", "index": 2, "content_block": tool_use},
        *(
            {
                "type": "content_block_delta",
                "index": 2,
                "delta": {"type": "input_json_delta", "partial_json": fragment},
            }
            for fragment in fragments
        ),
        {"type": "content_block_stop", "index": 2},
        {
            "type": "message_delta",
            "delta": {"stop_reason": "tool_use", "stop_sequence": None},
            "usage": {"output_tokens": 20},
        },
        {"type": "message_stop"},
    )


async def test_claude_stream_becomes_neutral_events():
    chain = Upstream(claude_stream()).chain("claude-opus-5-6", "openrouter")

    events = await collect(chain, [QUESTION])

    assert events[:-1] == [
        TurnStarted(),
        TextDelta("One moment."),
        ToolCallStarted("toolu_1", "compute"),
    ]
    finished = events[-1]
    assert isinstance(finished, TurnFinished)
    assert finished.stop_reason == "tool_calls"
    assert finished.usage == TokenUsage(input_tokens=95, output_tokens=20, cache_read_tokens=90)
    [call] = finished.message.tool_calls
    assert json.loads(call.arguments_json) == {"expression": "1 + 1"}


async def test_claude_gets_its_thinking_back_unchanged_in_the_next_step():
    upstream = Upstream(claude_stream(), claude_stream())
    chain = upstream.chain("claude-opus-5-6", "openrouter")
    message = (await collect(chain, [QUESTION]))[-1].message

    results = ToolResultsMessage((ToolResult("toolu_1", "2"),))
    await collect(chain, [QUESTION, message, results])

    [question, replayed, tool_results] = upstream.body(1)["messages"]
    assert replayed["content"][0] == THINKING
    assert replayed["content"][2]["input"] == {"expression": "1 + 1"}
    assert tool_results["content"][0]["tool_use_id"] == "toolu_1"
    assert question["content"][0]["source"]["data"] == "aW1n"
    assert upstream.body(0)["system"] == upstream.body(1)["system"]
    assert upstream.body(0)["tools"] == upstream.body(1)["tools"]


async def test_claude_request_avoids_what_current_models_reject():
    upstream = Upstream(claude_stream())

    await collect(upstream.chain("claude-opus-5-6", "openrouter"), [QUESTION])

    body = upstream.body(0)
    assert body["model"] == "anthropic/claude-opus-5.6"
    assert body["output_config"] == {"effort": "medium"}
    assert not {"tool_choice", "thinking", "temperature"} & body.keys()


async def test_claude_caches_the_fixed_part_and_the_conversation_so_far():
    upstream = Upstream(claude_stream(), claude_stream())
    chain = upstream.chain("claude-opus-5-6", "anthropic")
    message = (await collect(chain, [QUESTION]))[-1].message
    await collect(chain, [QUESTION, message, ToolResultsMessage((ToolResult("toolu_1", "2"),))])

    first, second = upstream.body(0), upstream.body(1)
    assert "cache_control" in first["system"][-1]
    assert "cache_control" in second["system"][-1]
    assert "cache_control" in first["messages"][-1]["content"][-1]
    assert "cache_control" in second["messages"][0]["content"][-1]
    assert "cache_control" in second["messages"][-1]["content"][-1]


async def test_several_images_are_cached_together_for_the_next_step():
    upstream = Upstream(
        claude_stream("compute", '{"expression": "2 + 2", "purpose": "it"}'), claude_stream()
    )
    runner = AgentRunner(create_registries(FakeMathEngine()), RunLimits(steps=2))
    request = run_request(version=2, canvas=document_canvas())

    async for _ in runner.start(request, upstream.chain("claude-opus-5-6", "anthropic")):
        pass

    first, second = upstream.body(0)["messages"], upstream.body(1)["messages"]
    assert [block["type"] for block in first[0]["content"]].count("image") == 3
    marked = [i for i, block in enumerate(first[0]["content"]) if "cache_control" in block]
    assert marked == [len(first[0]["content"]) - 1]
    assert second[0] == first[0]
    assert "cache_control" in second[-1]["content"][-1]


async def test_a_whole_run_on_claude():
    compute = '{"expression": "2 + 2", "purpose": "the sum"}'
    write = '{"markdown": "$4$", "region": "ink-1", "title": "Sum", "done": true}'
    upstream = Upstream(claude_stream("compute", compute), claude_stream("write_on_canvas", write))
    runner = AgentRunner(create_registries(FakeMathEngine()), RunLimits())

    chain = upstream.chain("claude-opus-5-6", "anthropic")
    events = [event async for event in runner.start(run_request(), chain)]

    [proposal] = [event.proposal for event in events if isinstance(event, ProposalEvent)]
    assert (proposal.markdown, proposal.anchor.region_id) == ("$4$", "ink-1")
    assert isinstance(events[-1], RunCompleted)
    [_, replayed, results] = upstream.body(1)["messages"]
    assert replayed["content"][0] == THINKING
    assert results["content"][0]["content"] == "4\nLaTeX: 4"


@pytest.mark.parametrize(
    ("account", "url"),
    [
        ("anthropic", "https://api.anthropic.com/v1/messages"),
        ("openrouter", "https://openrouter.ai/api/v1/messages"),
    ],
)
async def test_claude_requests_ignore_credentials_in_the_environment(monkeypatch, account, url):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "wrong-key")
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "https://wrong.example")
    upstream = Upstream(claude_stream())

    await collect(upstream.chain("claude-opus-5-6", account), [QUESTION])

    [request] = upstream.requests
    assert str(request.url) == url
    assert "secret-key" in str(request.headers.raw)
    assert "wrong-key" not in str(request.headers.raw)


def chat_stream(*chunks: dict) -> httpx2.Response:
    base = {"id": "c1", "object": "chat.completion.chunk", "created": 1, "model": "m"}
    lines = [": OPENROUTER PROCESSING"]
    lines += [f"data: {json.dumps({**base, **chunk})}" for chunk in chunks]
    body = "\n\n".join([*lines, "data: [DONE]"]) + "\n\n"
    return httpx2.Response(200, headers={"content-type": "text/event-stream"}, text=body)


def choice(delta: dict, finish_reason: str | None = None) -> dict:
    return {"choices": [{"index": 0, "delta": delta, "finish_reason": finish_reason}]}


def tool_fragment(index: int, arguments: str, **first: str) -> dict:
    function = {"arguments": arguments}
    call = {"index": index, "function": function}
    if first:
        call |= {"id": first["id"], "type": "function"}
        function["name"] = first["name"]
    return choice({"tool_calls": [call]})


@pytest.mark.parametrize(
    ("account", "address", "url"),
    [
        ("requesty", None, "https://router.requesty.ai/v1/chat/completions"),
        (
            "google",
            None,
            "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        ),
    ],
)
async def test_the_servers_own_free_services_are_asked_at_their_address(account, address, url):
    upstream = Upstream(chat_stream(choice({"content": "Hi"}, finish_reason="stop")))
    http = anthropic.DefaultAsyncHttpxClient(transport=httpx2.MockTransport(upstream._answer))
    gateway = ModelGateway({account: AccountKey("secret-key", address)}, DailyBudget(0), http)

    await collect(gateway.open_chain("free", {}), [QUESTION])

    assert str(upstream.requests[0].url) == url
    assert upstream.requests[0].headers["Authorization"] == "Bearer secret-key"


@pytest.mark.parametrize(
    ("account", "address", "url"),
    [
        (
            "cloudflare",
            CLOUDFLARE_URL.format(account_id="abc"),
            "https://api.cloudflare.com/client/v4/accounts/abc/ai/v1/chat/completions",
        ),
        ("zai", None, "https://api.z.ai/api/paas/v4/chat/completions"),
    ],
)
async def test_additional_server_services_keep_their_endpoint_addresses(account, address, url):
    upstream = Upstream(chat_stream(choice({"content": "Hi"}, finish_reason="stop")))
    http = anthropic.DefaultAsyncHttpxClient(transport=httpx2.MockTransport(upstream._answer))
    gateway = ModelGateway({}, DailyBudget(0), http)
    provider = gateway._adapter(account, AccountKey("secret-key", address))
    request = ModelRequest("test-model", 100, None, "Be exact.", (QUESTION,), ())

    _ = [event async for event in provider.stream(request)]

    assert str(upstream.requests[0].url) == url
    assert upstream.requests[0].headers["Authorization"] == "Bearer secret-key"


@pytest.mark.parametrize("field", ["reasoning", "reasoning_content"])
async def test_thoughts_count_as_work_and_stay_out_of_the_answer(field):
    stream = chat_stream(
        choice({"role": "assistant", "content": ""}),
        choice({field: "Let me see."}),
        choice({"content": "Two."}, finish_reason="stop"),
    )
    chain = Upstream(stream).chain("free", "openrouter")
    route = chain.routes[0]
    request = ModelRequest(route.spec.model, 100, None, "Be exact.", (QUESTION,), ())

    events = [event async for event in route.provider.stream(request)]

    assert events[:-1] == [TurnStarted(), StreamProgress(), TextDelta("Two."), StreamProgress()]


async def test_fragmented_tool_calls_are_put_back_together():
    upstream = Upstream(
        chat_stream(
            choice({"role": "assistant", "content": "Hm. "}),
            tool_fragment(0, "", id="a", name="compute"),
            tool_fragment(0, '{"expression":'),
            tool_fragment(0, ' "1"}'),
            tool_fragment(1, '{"expression": "2"}', id="b", name="compute"),
            choice({}, finish_reason="stop"),
            {"choices": [], "usage": usage(prompt=30, completion=4)},
        )
    )

    events = await collect(upstream.chain("own:groq:qwen", "groq"), [QUESTION])

    assert events[:-1] == [
        TurnStarted(),
        TextDelta("Hm. "),
        ToolCallStarted("a", "compute"),
        ToolCallStarted("b", "compute"),
    ]
    finished = events[-1]
    assert [call.arguments_json for call in finished.message.tool_calls] == [
        '{"expression": "1"}',
        '{"expression": "2"}',
    ]
    assert finished.stop_reason == "tool_calls"
    assert finished.usage == TokenUsage(30, 4)


def usage(prompt: int, completion: int) -> dict:
    return {
        "prompt_tokens": prompt,
        "completion_tokens": completion,
        "total_tokens": prompt + completion,
    }


async def test_broken_arguments_are_not_replayed_to_the_server():
    broken = chat_stream(
        tool_fragment(0, '{"expression": "1', id="a", name="compute"),
        choice({}, finish_reason="tool_calls"),
    )
    upstream = Upstream(broken, chat_stream(choice({"content": "Ok"}, "stop")))
    chain = upstream.chain("own:groq:qwen", "groq")
    message = (await collect(chain, [QUESTION]))[-1].message

    results = ToolResultsMessage((ToolResult("a", "Invalid JSON", is_error=True),))
    await collect(chain, [QUESTION, message, results])

    [_, _, assistant, tool] = upstream.body(1)["messages"]
    assert assistant["tool_calls"][0]["function"]["arguments"] == "{}"
    assert tool == {"role": "tool", "tool_call_id": "a", "content": "Error: Invalid JSON"}


async def test_repaired_tool_arguments_are_preserved_in_history():
    latex_call = chat_stream(
        tool_fragment(0, r'{"markdown": "$\pi$"}', id="a", name="write_on_canvas"),
        choice({}, finish_reason="tool_calls"),
    )
    upstream = Upstream(latex_call, chat_stream(choice({"content": "Ok"}, "stop")))
    chain = upstream.chain("own:groq:qwen", "groq")
    message = (await collect(chain, [QUESTION]))[-1].message

    results = ToolResultsMessage((ToolResult("a", "Proposed."),))
    await collect(chain, [QUESTION, message, results])

    [_, _, assistant, _] = upstream.body(1)["messages"]
    assert json.loads(assistant["tool_calls"][0]["function"]["arguments"]) == {"markdown": r"$\pi$"}


async def test_json_mode_sets_response_format_and_retries_without_it_on_400():
    rejected = httpx2.Response(400, json={"error": {"message": "response_format unsupported"}})
    ok = chat_stream(choice({"content": '{"ok": true}'}, finish_reason="stop"))
    upstream = Upstream(rejected, ok)
    chain = upstream.chain("own:groq:qwen", "groq")
    route = chain.routes[0]
    request = ModelRequest(
        route.spec.model, 100, None, "JSON only.", (QUESTION,), (), json_mode=True
    )

    events = [event async for event in route.provider.stream(request)]

    assert upstream.body(0)["response_format"] == {"type": "json_object"}
    assert "response_format" not in upstream.body(1)
    assert any(isinstance(event, TextDelta) and event.text == '{"ok": true}' for event in events)


def test_visible_text_strips_think_tags_anywhere_in_stream():
    from app.llm.visible_text import VisibleText

    visible = VisibleText()
    chunks = ["Hello ", "<thi", "nk>secret", " thought</thi", "nk>world", " <think>again</think>!"]
    emitted = [visible.add(chunk) for chunk in chunks]
    emitted.append(visible.finish())
    assert "".join(emitted) == "Hello world !"

    unclosed = VisibleText()
    out = unclosed.add("Keep<think>drop me") + unclosed.finish()
    assert out == "Keep"

    raw_json = '{"summary":"Use <think> tags","pair":"<think>x</think>"}'
    whole = VisibleText(json_mode=True)
    assert whole.add(raw_json) + whole.finish() == raw_json

    by_char = VisibleText(json_mode=True)
    streamed = "".join(by_char.add(ch) for ch in '<think>h "q"</think>' + raw_json)
    assert streamed + by_char.finish() == raw_json


async def test_too_many_tool_calls_in_one_turn_fails():
    fragments = [tool_fragment(i, "{}", id=f"c{i}", name="compute") for i in range(101)]
    upstream = Upstream(chat_stream(*fragments, choice({}, finish_reason="tool_calls")))

    error = await first_failure(upstream.chain("own:groq:qwen", "groq"))

    assert error.reason == "unavailable"


async def test_oversized_tool_arguments_fail():
    stream = chat_stream(
        tool_fragment(0, "a" * 600_000, id="c0", name="compute"),
        tool_fragment(0, "b" * 500_000),
        choice({}, finish_reason="tool_calls"),
    )
    upstream = Upstream(stream)

    error = await first_failure(upstream.chain("own:groq:qwen", "groq"))

    assert error.reason == "unavailable"


async def test_tool_calls_without_index_are_kept_separate_and_continuations_attach():
    upstream = Upstream(
        chat_stream(
            choice(
                {
                    "tool_calls": [
                        {
                            "id": "g1",
                            "type": "function",
                            "function": {"name": "compute", "arguments": '{"expression":'},
                        }
                    ]
                }
            ),
            choice({"tool_calls": [{"function": {"arguments": ' "1 + 1"}'}}]}),
            choice(
                {
                    "tool_calls": [
                        {
                            "id": "g2",
                            "type": "function",
                            "function": {"name": "compute", "arguments": '{"expression": "2 + 2"}'},
                        }
                    ]
                }
            ),
            choice({}, finish_reason="tool_calls"),
        )
    )

    events = await collect(upstream.chain("own:google:gemini", "google"), [QUESTION])
    finished = events[-1]
    assert isinstance(finished, TurnFinished)
    assert [(c.id, c.name, c.arguments_json) for c in finished.message.tool_calls] == [
        ("g1", "compute", '{"expression": "1 + 1"}'),
        ("g2", "compute", '{"expression": "2 + 2"}'),
    ]


async def test_extra_content_is_replayed_only_when_present():
    sig = {"google": {"thought_signature": "sig-123"}}
    first = chat_stream(
        choice(
            {
                "tool_calls": [
                    {
                        "index": 0,
                        "id": "g1",
                        "type": "function",
                        "function": {"name": "compute", "arguments": "{}"},
                        "extra_content": sig,
                    },
                    {
                        "index": 1,
                        "id": "g2",
                        "type": "function",
                        "function": {"name": "compute", "arguments": "{}"},
                    },
                ]
            }
        ),
        choice({}, finish_reason="tool_calls"),
    )
    upstream = Upstream(first, chat_stream(choice({"content": "Done"}, "stop")))
    chain = upstream.chain("own:google:gemini", "google")
    message = (await collect(chain, [QUESTION]))[-1].message

    results = ToolResultsMessage((ToolResult("g1", "1"), ToolResult("g2", "2")))
    await collect(chain, [QUESTION, message, results])

    replayed = next(m for m in upstream.body(1)["messages"] if m["role"] == "assistant")
    assert replayed["tool_calls"][0]["extra_content"] == sig
    assert "extra_content" not in replayed["tool_calls"][1]


async def test_reasoning_details_are_replayed_when_present():
    details = [{"type": "reasoning.encrypted", "data": "abc"}]
    first = chat_stream(
        choice({"reasoning_details": details}),
        tool_fragment(0, "{}", id="r1", name="compute"),
        choice({}, finish_reason="tool_calls"),
    )
    upstream = Upstream(first, chat_stream(choice({"content": "Done"}, "stop")))
    chain = upstream.chain("free", "openrouter")
    message = (await collect(chain, [QUESTION]))[-1].message

    await collect(chain, [QUESTION, message, ToolResultsMessage((ToolResult("r1", "1"),))])

    replayed = next(m for m in upstream.body(1)["messages"] if m["role"] == "assistant")
    assert replayed["reasoning_details"] == details


class EndlessBody(httpx2.AsyncByteStream):
    def __init__(self, first: str) -> None:
        self._first = first.encode()
        self.is_closed = False

    async def __aiter__(self):
        yield self._first
        while True:
            await asyncio.sleep(0.001)
            yield b": still working\n\n"

    async def aclose(self) -> None:
        self.is_closed = True


@pytest.mark.parametrize(
    ("model_id", "answer"),
    [("claude-opus-5-6", claude_stream()), ("free", chat_stream(choice({"content": "Hi"})))],
)
async def test_closing_the_stream_closes_the_connection(model_id: str, answer: httpx2.Response):
    body = EndlessBody(answer.text)
    response = httpx2.Response(200, headers={"content-type": "text/event-stream"}, stream=body)
    chain = Upstream(response).chain(model_id, "openrouter")
    events = chain.stream(prompts(QUESTION, tools=[TOOL]))

    assert await anext(events) == TurnStarted()
    assert not body.is_closed
    await events.aclose()

    assert body.is_closed


@pytest.mark.parametrize(
    ("respond", "reason"),
    [
        (lambda: httpx2.Response(402, json={"error": {"message": "no credits"}}), "no_credit"),
        (lambda: httpx2.Response(401, json={"error": {"message": "bad key"}}), "bad_key"),
        (lambda: httpx2.Response(404, json={"error": {"message": "no model"}}), "rejected"),
        (lambda: httpx2.Response(529, json={"error": {"message": "busy"}}), "unavailable"),
    ],
)
@pytest.mark.parametrize("model_id", ["claude-opus-5-6", "free"])
async def test_http_errors_keep_only_their_reason(
    respond: Callable[[], httpx2.Response], reason: str, model_id: str
):
    chain = Upstream(respond()).chain(model_id, "openrouter")

    error = await first_failure(chain)

    assert error.reason == reason
    assert "credits" not in str(error)


async def test_retry_after_is_kept():
    limited = httpx2.Response(429, headers={"retry-after": "7"}, json={"error": {"message": "x"}})

    error = await first_failure(Upstream(limited).chain("own:groq:qwen", "groq"))

    assert (error.reason, error.retry_after_s) == ("rate_limited", 7.0)


async def test_an_error_inside_a_successful_stream_counts_as_a_failure():
    stream = chat_stream({"error": {"code": 429, "message": "Provider returned error"}})

    error = await first_failure(Upstream(stream).chain("own:groq:qwen", "groq"))

    assert error.reason == "rate_limited"


@pytest.mark.parametrize(
    ("error_type", "reason"),
    [
        ("overloaded_error", "unavailable"),
        ("rate_limit_error", "rate_limited"),
        ("billing_error", "no_credit"),
        ("something_new", "unavailable"),
    ],
)
async def test_a_claude_error_inside_a_successful_stream_keeps_its_meaning(error_type, reason):
    stream = sse({"type": "error", "error": {"type": error_type, "message": "x"}})

    error = await first_failure(Upstream(stream).chain("claude-opus-5-6", "anthropic"))

    assert error.reason == reason


async def test_a_spend_limit_is_not_mistaken_for_a_busy_moment():
    details = {"error_code": "enforced_spend_limit_reached"}
    error_body = {"type": "rate_limit_error", "message": "x", "details": details}
    refused = httpx2.Response(429, json={"type": "error", "error": error_body})

    error = await first_failure(Upstream(refused).chain("claude-opus-5-6", "anthropic"))

    assert error.reason == "no_credit"


@pytest.mark.parametrize(
    ("model_id", "answer"),
    [
        ("claude-opus-5-6", claude_stream().text.partition("event: message_delta")[0]),
        ("claude-opus-5-6", ""),
        ("free", chat_stream(choice({"content": "The ans"})).text),
        ("free", ""),
    ],
)
async def test_an_answer_that_just_stops_counts_as_a_failure(model_id: str, answer: str):
    headers = {"content-type": "text/event-stream"}
    response = httpx2.Response(200, headers=headers, text=answer)

    error = await first_failure(Upstream(response).chain(model_id, "openrouter"))

    assert error.reason == "unavailable"


async def first_failure(chain: FallbackChain) -> LLMError:
    route = chain.routes[0]
    request = ModelRequest(route.spec.model, 100, None, "Be exact.", (QUESTION,), (TOOL,))
    with pytest.raises(LLMError) as caught:
        async for _ in route.provider.stream(request):
            pass
    return caught.value
