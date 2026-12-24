"""Recording AI runs, and the monthly allowance of a plan. The counting itself happens in the
database and is checked against the real one by scripts/check_access.py."""

import asyncio

import httpx
import pytest
from pydantic import SecretStr

from app.agent.runner import RunReport
from app.llm.base import LLMError
from app.llm.budget import DailyBudget, MeteredProvider
from app.llm.catalog import HAIKU, CatalogModel, Price, RouteSpec
from app.llm.chain import FallbackChain, Route
from app.llm.types import TokenUsage
from app.users.run_ledger import RunLedger
from app.users.server_access import ServerAccess
from tests.conftest import SERVER_KEY, SUPABASE_URL, FakeSupabase
from tests.fakes import ScriptedProvider, chain_of, prompts, run_payload, turn


def signed_in(supabase: FakeSupabase, user_id: str = "user-1") -> dict[str, str]:
    return {"Authorization": f"Bearer {supabase.token(user_id)}"}


async def run(client: httpx.AsyncClient, headers: dict | None = None, **overrides):
    response = await client.post(
        "/api/agent/runs", json=run_payload(**overrides), headers=headers or {}
    )
    # Runs are recorded in the background.
    await asyncio.sleep(0.01)
    return response


def use_chain(monkeypatch: pytest.MonkeyPatch, gateway, chain: FallbackChain) -> None:
    monkeypatch.setattr(gateway, "open_chain", lambda *args, **kwargs: chain)


# ------------------------------------------- Records ---------------------------------------------


async def test_a_run_of_a_user_is_recorded_without_its_content(client, supabase, gateway):
    gateway.provider = ScriptedProvider(turn("The secret answer"))

    await run(client, signed_in(supabase), instruction="A secret question")

    [record] = supabase.runs.values()
    assert record.pop("id")
    assert record.pop("started_at")
    assert record.pop("duration_ms") >= 0
    assert record == {
        "user_id": "user-1",
        "is_guest": False,
        "status": "completed",
        "error_code": None,
        "service": "openrouter",
        "model": "free-model-0",
        "paid_by": "innki",
        "counts_toward_plan": True,
        "input_tokens": 100,
        "output_tokens": 10,
        "cost_usd": 0,
    }
    sent = b"".join(request.content for request in supabase.requests)
    assert b"secret" not in sent
    assert b"Homework" not in sent, "the title of the document"


async def test_a_run_of_a_guest_is_recorded_without_an_address(make_client, supabase):
    client = make_client(client_ip_header="X-Real-IP")

    await run(client, {"X-Real-IP": "203.0.113.7"})

    [record] = supabase.runs.values()
    assert record["is_guest"] is True
    assert record["user_id"] is None
    assert "203.0.113.7" not in str(record)


async def test_a_failed_run_is_recorded_with_its_reason_and_does_not_count(
    client, supabase, gateway
):
    gateway.provider = ScriptedProvider(*[[LLMError("rejected", 400)]] * 3)

    await run(client, signed_in(supabase))

    [record] = supabase.runs.values()
    assert (record["status"], record["error_code"]) == ("failed", "model_unavailable")
    assert record["model"] is None
    assert record["counts_toward_plan"] is False


async def test_a_run_that_the_user_stops_counts(supabase):
    ledger = _ledger(supabase)
    record = ledger.open(chain_of(ScriptedProvider()), "user-1")
    await record.reserve()

    record.finish(RunReport("cancelled", None, TokenUsage(), 1.0))
    await ledger.aclose()

    [row] = supabase.runs.values()
    assert (row["status"], row["counts_toward_plan"]) == ("cancelled", True)


@pytest.mark.parametrize(("text", "counts"), [("", False), ("An answer all the same.", True)])
async def test_a_question_that_comes_again_with_other_notes_counts_once(
    client, supabase, gateway, text, counts
):
    call = ("open_notes", {"notes": ["note-1"]})
    gateway.provider = ScriptedProvider(turn(text, calls=[call]))

    library = [{"id": "note-1", "title": "Lecture 4"}]
    response = await run(client, signed_in(supabase), version=4, library=library)

    assert "event: notes.requested" in response.text
    [record] = supabase.runs.values()
    assert (record["status"], record["counts_toward_plan"]) == ("completed", counts)


async def test_the_record_has_what_a_run_cost_us(supabase):
    price = Price(input=100, cache_write=100, cache_read=100, output=1000)
    provider = MeteredProvider(ScriptedProvider(turn("Hi")), price, DailyBudget(100))
    model = CatalogModel("paid", "Paid", "fast", HAIKU.routes, price)
    chain = FallbackChain([Route(model, model.routes[0], provider, uses_own_key=False)])
    ledger = _ledger(supabase)
    record = ledger.open(chain, None)
    async for _ in chain.stream(prompts()):
        pass

    record.finish(RunReport("completed", None, TokenUsage(100, 10), 1.0))
    await ledger.aclose()

    [row] = supabase.runs.values()
    assert row["cost_usd"] == pytest.approx(0.02)
    assert (row["service"], row["model"]) == ("anthropic", "paid")


async def test_what_runs_on_a_users_own_server_stays_unknown(supabase):
    spec = RouteSpec("custom", "acme-internal-model")
    model = CatalogModel("own:custom:acme-internal-model", "Acme", "balanced", (spec,))
    chain = FallbackChain([Route(model, spec, ScriptedProvider(turn("Hi")), uses_own_key=True)])
    ledger = _ledger(supabase)
    record = ledger.open(chain, "user-1")
    async for _ in chain.stream(prompts()):
        pass

    record.finish(RunReport("completed", None, TokenUsage(), 1.0))
    await ledger.aclose()

    assert "acme" not in str(supabase.runs)


@pytest.mark.parametrize("has_server_key", [True, False], ids=["outage", "no server key"])
async def test_runs_go_on_when_they_cannot_be_recorded(
    make_client, supabase, has_server_key, caplog
):
    client = make_client(has_server_key=has_server_key)
    user = signed_in(supabase)
    await run(client, user)  # caches the signing keys
    supabase.runs.clear()
    supabase.is_down = True

    responses = [await run(client, user), await run(client)]

    assert all("run.completed" in response.text for response in responses)
    assert supabase.runs == {}
    assert SERVER_KEY not in caplog.text


async def test_a_slow_database_does_not_delay_the_end_of_a_run(supabase):
    answered = asyncio.Event()

    async def answer_late(_: httpx.Request) -> httpx.Response:
        await answered.wait()
        return httpx.Response(201)

    ledger = _ledger(supabase, answer_late)
    record = ledger.open(chain_of(ScriptedProvider()), None)

    record.finish(RunReport("completed", None, TokenUsage(), 1.0))  # returns at once

    asyncio.get_running_loop().call_later(0.05, answered.set)
    await ledger.aclose()
    assert answered.is_set(), "a shutdown waits for the last records"


# ------------------------------------------ Allowance --------------------------------------------


async def test_a_used_up_allowance_refuses_the_run_and_says_when_it_renews(
    client, supabase, gateway
):
    supabase.run_limit = 2
    user = signed_in(supabase)

    responses = [await run(client, user) for _ in range(3)]

    assert [response.status_code for response in responses] == [200, 200, 403]
    error = responses[2].json()["error"]
    assert error["code"] == "plan_limit"
    assert "the 2 AI answers that the Free plan" in error["message"]
    assert "1 January 2027" in error["message"]
    assert len(gateway.provider.requests) == 2
    assert len(supabase.runs) == 2


async def test_guests_and_other_users_have_their_own_limits(client, supabase):
    supabase.run_limit = 1
    await run(client, signed_in(supabase))

    assert (await run(client, signed_in(supabase, "user-2"))).status_code == 200
    assert (await run(client)).status_code == 200


async def test_an_invalid_request_does_not_use_up_the_allowance(client, supabase):
    canvas = {"regions": [], "focus": "selection"}
    payload = run_payload(canvas=canvas)
    payload["canvas"]["snapshot"]["imageBase64"] = "bm90IGFuIGltYWdl"

    response = await client.post("/api/agent/runs", json=payload, headers=signed_in(supabase))

    assert response.status_code == 422
    assert supabase.runs == {}


async def test_runs_on_the_users_own_account_do_not_count(client, supabase, gateway, monkeypatch):
    supabase.run_limit = 0
    chain = chain_of(ScriptedProvider(turn("Hi")), own_key=True)
    use_chain(monkeypatch, gateway, chain)

    response = await run(client, signed_in(supabase))

    assert response.status_code == 200
    [record] = supabase.runs.values()
    assert (record["paid_by"], record["counts_toward_plan"]) == ("user", False)


async def test_an_own_account_goes_on_after_the_allowance_but_never_at_our_expense(
    client, supabase, gateway, monkeypatch
):
    supabase.run_limit = 0
    own, ours = ScriptedProvider([LLMError("no_credit", 402)]), ScriptedProvider(turn("Hi"))
    use_chain(monkeypatch, gateway, chain_of(own, ours, own_key=True))

    response = await run(client, signed_in(supabase))

    assert len(own.requests) == 1
    assert ours.requests == []
    assert "has no credit" in response.text


async def test_falling_back_from_the_own_account_to_ours_counts(
    client, supabase, gateway, monkeypatch
):
    own, ours = ScriptedProvider([LLMError("no_credit", 402)]), ScriptedProvider(turn("Hi"))
    use_chain(monkeypatch, gateway, chain_of(own, ours, own_key=True))

    await run(client, signed_in(supabase))

    [record] = supabase.runs.values()
    assert (record["paid_by"], record["counts_toward_plan"]) == ("innki", True)


async def test_the_token_of_a_deleted_account_runs_nothing(client, supabase, gateway):
    supabase.deleted_users.add("user-1")

    response = await run(client, signed_in(supabase))

    assert response.status_code == 401
    assert gateway.provider.requests == []


async def test_reserve_ignores_extra_columns(supabase):
    def with_extra(_: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json=[
                {
                    "is_allowed": True,
                    "run_limit": 10,
                    "plan_name": "Free",
                    "renews_at": "2027-01-01T00:00:00+00:00",
                    "extra_column": "future",
                }
            ],
        )

    allowance = await _ledger(supabase, with_extra).reserve("r1", "user-1")
    assert allowance is not None
    assert allowance.is_allowed is True


@pytest.mark.parametrize("body", [b"[]", b"null", b"<html>", b"[{}]", b"{}"])
async def test_reserve_treats_unreadable_answers_as_unknown(supabase, body):
    ledger = _ledger(supabase, lambda _: httpx.Response(200, content=body))
    assert await ledger.reserve("r1", "user-1") is None


# ------------------------------------------- Helpers ---------------------------------------------


def _ledger(supabase: FakeSupabase, handler=None) -> RunLedger:
    http = httpx.AsyncClient(transport=httpx.MockTransport(handler or supabase.handle))
    return RunLedger(ServerAccess(SUPABASE_URL, SecretStr(SERVER_KEY), http))
