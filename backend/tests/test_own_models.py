"""Any model of the user's own account: where it runs, who pays, and what if it can do less."""

import json
from typing import get_args

import anthropic
import httpx2
import pytest

from app.agent.protocol import MessageDelta, ProposalEvent, ProviderId, RunCompleted, RunFailed
from app.agent.runner import AgentRunner, RunLimits
from app.agent.tools.registry import create_registries
from app.core.errors import InvalidRequest
from app.llm.accounts import SERVICES, Account, AccountKey
from app.llm.budget import DailyBudget
from app.llm.gateway import ModelGateway
from app.llm.own_models import chat_models, own_model
from app.llm.types import ModelName
from app.llm.visible_text import VisibleText
from tests.fakes import FakeMathEngine, run_request

SERVER_KEYS = {"openrouter": "server", "groq": "server", "anthropic": "server"}
KEYS = {account: AccountKey("mine") for account in SERVICES} | {
    "custom": AccountKey("mine", "https://ai.example/v1")
}


class Service:
    """An AI service that refuses, like real ones do, what its model cannot handle."""

    def __init__(self, *, sees: bool = True, has_tools: bool = True, status: int = 200) -> None:
        self._sees, self._has_tools, self._status = sees, has_tools, status
        self.requests: list[httpx2.Request] = []
        http = anthropic.DefaultAsyncHttpxClient(transport=httpx2.MockTransport(self._answer))
        self.gateway = ModelGateway(SERVER_KEYS, DailyBudget(1), http, http)

    @property
    def bodies(self) -> list[dict]:
        return [json.loads(request.content) for request in self.requests]

    async def run(self, model: str, **request) -> list:
        runner = AgentRunner(create_registries(FakeMathEngine()), RunLimits())
        chain = self.gateway.open_chain(model, KEYS, is_guest=False)
        return [event async for event in runner.start(run_request(version=2, **request), chain)]

    def _answer(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(request)
        body = json.loads(request.content)
        if self._status != 200:
            return httpx2.Response(self._status, json={"error": {"message": "no"}})
        if "image_url" in request.content.decode() and not self._sees:
            return httpx2.Response(404, json={"error": {"message": "no image input"}})
        if "tools" in body and not self._has_tools:
            return httpx2.Response(400, json={"error": {"message": "tools are not supported"}})
        delta = {"content": "4"}
        if "tools" in body:
            arguments = json.dumps({"markdown": "4", "region": "ink-1", "done": True})
            function = {"name": "write_on_canvas", "arguments": arguments}
            delta = {"tool_calls": [{"index": 0, "id": "a", "function": function}]}
        chunk = {"choices": [{"index": 0, "delta": delta, "finish_reason": "stop"}]}
        return httpx2.Response(
            200,
            headers={"content-type": "text/event-stream"},
            text=f"data: {json.dumps(chunk)}\n\ndata: [DONE]\n\n",
        )


def test_the_protocol_offers_exactly_the_accounts_there_are():
    assert get_args(ProviderId) == get_args(Account) == tuple(SERVICES)


@pytest.mark.parametrize(
    ("model", "url"),
    [
        ("own:openrouter:nvidia/nemotron-3:free", "https://openrouter.ai/api/v1/chat/completions"),
        ("own:openai:gpt-5.5", "https://api.openai.com/v1/chat/completions"),
        (
            "own:google:gemini-3-pro",
            "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        ),
        ("own:nvidia:nvidia/nemotron", "https://integrate.api.nvidia.com/v1/chat/completions"),
        ("own:custom:llama:70b", "https://ai.example/v1/chat/completions"),
    ],
)
async def test_a_model_runs_at_its_service_with_the_users_key(model, url):
    service = Service()

    events = await service.run(model)

    assert isinstance(events[-1], RunCompleted)
    assert events[0].model.id == model
    [request] = service.requests
    assert str(request.url) == url
    assert request.headers["Authorization"] == "Bearer mine"
    assert service.bodies[0]["model"] == model.split(":", 2)[2]


async def test_a_request_holds_only_what_every_service_knows():
    service = Service()

    await service.run("own:custom:llama")

    assert service.bodies[0].keys() == {"model", "messages", "tools", "stream"}


@pytest.mark.parametrize(
    ("model", "endpoint", "effort"),
    [
        ("own:anthropic:claude-opus-5-6", "anthropic", "medium"),  # as in the catalog
        ("own:anthropic:claude-something-new", "anthropic", None),
        ("own:openrouter:anthropic/claude-something-new", "openrouter-claude", None),
        ("own:openrouter:meta/llama", "openrouter", None),
    ],
)
def test_claude_is_reached_through_its_own_api(model, endpoint, effort):
    [route] = own_model(model).routes

    assert (route.endpoint, route.effort) == (endpoint, effort)
    assert bool(route.simpler_forms) is (endpoint == "openrouter")


@pytest.mark.parametrize(
    "model_id",
    ["own:", "own:openai", "own:openai:", "own:evil:x", "own:openai:a b", "own:groq:a\n"],
)
def test_an_id_that_names_no_model_is_refused(model_id):
    with pytest.raises(InvalidRequest):
        Service().gateway.open_chain(model_id, KEYS, is_guest=False)


# ---------------------------------------- Who pays for it ----------------------------------------


async def test_an_own_model_never_runs_on_the_servers_money():
    service = Service(status=402)

    [failed] = await service.run("own:groq:llama")

    assert isinstance(failed, RunFailed)
    assert failed.error.code == "no_credit"
    assert failed.error.message == "Your Groq account has no credit for llama."
    assert {request.headers["Authorization"] for request in service.requests} == {"Bearer mine"}
    assert Service().gateway.open_chain("own:groq:llama", {}, is_guest=False).routes == ()


def test_an_own_groq_key_does_not_put_the_free_model_before_better_ones():
    chain = Service().gateway.open_chain("auto", {"groq": AccountKey("mine")}, is_guest=False)

    assert not any(route.uses_own_key for route in chain.routes)


# ------------------------------------ Models that can do less ------------------------------------


async def test_a_model_without_vision_works_with_text_and_the_user_is_told():
    service = Service(sees=False)

    events = await service.run("own:openrouter:some/text-model")

    refused, answered = service.bodies
    assert "image_url" in str(refused)
    assert "image_url" not in str(answered)
    assert "CANNOT see the images" in str(answered)
    assert "$x = 2$" in str(answered), "typed text is still there"
    assert isinstance(events[1].label, str) and "cannot read images" in events[1].label
    assert events[1].id == "own-key"
    assert any(isinstance(event, ProposalEvent) for event in events)


async def test_a_model_without_tools_answers_in_the_chat():
    service = Service(has_tools=False)

    events = await service.run("own:custom:old-model")

    assert len(service.requests) == 3
    assert "image_url" in str(service.bodies[-1]), "it can still see"
    system = service.bodies[-1]["messages"][0]["content"]
    assert "write_on_canvas" not in system and "`compute`" not in system
    assert "cannot use tools" in events[1].label
    assert "".join(event.text for event in events if isinstance(event, MessageDelta)) == "4"


async def test_a_model_with_neither_gets_plain_text():
    service = Service(sees=False, has_tools=False)

    events = await service.run("own:custom:old-model")

    assert isinstance(events[-1], RunCompleted)
    assert all(isinstance(message["content"], str) for message in service.bodies[-1]["messages"])


@pytest.mark.parametrize(("status", "requests"), [(401, 1), (400, 4)])
async def test_only_a_refused_request_is_made_again_in_a_simpler_form(status, requests):
    service = Service(status=status)

    [failed] = await service.run("own:custom:model")

    assert isinstance(failed, RunFailed)
    assert len(service.requests) == requests


# --------------------------------------------- Lists ---------------------------------------------


def test_the_list_leaves_out_what_cannot_chat():
    names = ["whisper-1", "gpt-5.5", "text-embedding-3", "gpt-4o-mini-tts", "Gemma"]

    assert [m.id for m in chat_models(ModelName(n, n) for n in names)] == ["Gemma", "gpt-5.5"]


async def test_lists_of_all_services_are_read_alike():
    def answer(request: httpx2.Request) -> httpx2.Response:
        assert request.url.path.endswith("/models")
        models = [{"id": "models/gemini-3"}, {"id": "a/b", "name": "B by A", "pricing": {}}]
        return httpx2.Response(200, json={"data": models})

    http = anthropic.DefaultAsyncHttpxClient(transport=httpx2.MockTransport(answer))

    models = await ModelGateway({}, DailyBudget(0), http).list_models("google", KEYS["google"])

    assert models == [ModelName("a/b", "B by A"), ModelName("gemini-3", "gemini-3")]


async def test_the_list_of_claude_models():
    def answer(request: httpx2.Request) -> httpx2.Response:
        assert "mine" in request.headers["Authorization"]
        model = {
            "type": "model",
            "id": "claude-x",
            "display_name": "Claude X",
            "created_at": "2026",
        }
        page = {"data": [model], "has_more": False, "first_id": "claude-x", "last_id": "claude-x"}
        return httpx2.Response(200, json=page)

    http = anthropic.DefaultAsyncHttpxClient(transport=httpx2.MockTransport(answer))
    gateway = ModelGateway({}, DailyBudget(0), http)

    models = await gateway.list_models("anthropic", KEYS["anthropic"])

    assert models == [ModelName("claude-x", "Claude X")]


# ----------------------------------------- Thinking aloud ----------------------------------------


@pytest.mark.parametrize(
    ("answer", "shown"),
    [
        ("<think>hm, 2 < 3</think>\nIt is 4.", "\nIt is 4."),
        ("\n<think>\n</think>Yes", "Yes"),
        ("<th> is a tag", "<th> is a tag"),
        ("a <think>b</think>", "a <think>b</think>"),
        ("<thi", "<thi"),
        ("<think>never done", ""),
        ("  4", "  4"),
    ],
)
@pytest.mark.parametrize("size", [1, 3, 100])
def test_thoughts_are_left_out_however_the_answer_is_cut_into_pieces(answer, shown, size):
    visible = VisibleText()

    pieces = [visible.add(answer[i : i + size]) for i in range(0, len(answer), size)]

    assert "".join([*pieces, visible.finish()]) == shown
