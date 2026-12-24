"""The HTTP surface: streaming, sign-in, limits, credentials and error shapes."""

import asyncio
import json
import logging
import time

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec

from app.api import run_upload
from app.core.auth import TokenVerifier
from app.core.errors import ModelNotSetUp, ServiceUnavailable
from app.core.logging import SafeFormatter
from app.llm.accounts import AccountKey
from app.llm.base import LLMError
from tests.fakes import SNAPSHOT, ScriptedProvider, run_payload, turn


def signed_in(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def run(client: httpx.AsyncClient, headers: dict | None = None, **overrides):
    return await client.post("/api/agent/runs", json=run_payload(**overrides), headers=headers)


# ------------------------------------------ Streaming --------------------------------------------


async def test_a_run_is_streamed_as_named_server_sent_events(client, gateway):
    write = (
        "write_on_canvas",
        {"markdown": "Grüße: $\\emptyset$", "region": "ink-1", "done": True},
    )
    gateway.provider = ScriptedProvider(turn("One.\nTwo.", calls=[write]))

    response = await run(client)

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    assert response.headers["x-accel-buffering"] == "no"
    frames = [frame.split("\r\n") for frame in response.text.strip().split("\r\n\r\n")]
    assert all(len(frame) == 2 for frame in frames), "one event line and one data line"
    names = [event.removeprefix("event: ") for event, _ in frames]
    payloads = [json.loads(data.removeprefix("data: ")) for _, data in frames]
    assert names == [payload["type"] for payload in payloads]
    assert names[0] == "run.started"
    assert names[-1] == "run.completed"
    proposal = payloads[names.index("proposal")]["proposal"]
    assert proposal["markdown"] == "Grüße: $\\emptyset$"
    assert proposal["anchor"] == {"regionId": "ink-1"}


# ------------------------------------------- Sign-in ---------------------------------------------


async def test_no_token_means_guest(client):
    assert (await run(client)).status_code == 200


async def test_a_valid_token_is_accepted(client, supabase):
    assert (await run(client, signed_in(supabase.token()))).status_code == 200


async def test_bad_tokens_are_refused_instead_of_treated_as_guests(client, supabase):
    stranger = jwt.encode(
        {"sub": "user-1", "aud": "authenticated", "exp": time.time() + 60},
        ec.generate_private_key(ec.SECP256R1()),
        "ES256",
        headers={"kid": "key-1"},
    )
    bad_tokens = {
        "garbage": "abc",
        "expired": supabase.token(exp=time.time() - 10),
        "other audience": supabase.token(aud="service"),
        "other issuer": supabase.token(iss="https://evil.test/auth/v1"),
        "wrong signature": stranger,
        "unsigned": jwt.encode({"sub": "user-1"}, "", "none", headers={"kid": "key-1"}),
    }

    for name, token in bad_tokens.items():
        response = await run(client, signed_in(token))
        assert response.status_code == 401, name
        assert response.json()["error"]["code"] == "invalid_token", name


async def test_an_outage_of_the_key_server_is_not_blamed_on_the_token(client, supabase):
    supabase.is_down = True

    assert (await run(client, signed_in(supabase.token()))).status_code == 503


async def test_users_stay_signed_in_while_the_key_server_is_down(client, supabase, monkeypatch):
    monkeypatch.setattr(TokenVerifier, "KEYS_TTL_S", -1)  # cached keys are always out of date
    monkeypatch.setattr(TokenVerifier, "MIN_REFRESH_INTERVAL_S", 0)
    user = signed_in(supabase.token())
    assert (await run(client, user)).status_code == 200
    supabase.is_down = True

    assert (await run(client, user)).status_code == 200
    stranger = jwt.encode({"sub": "x"}, supabase.signing_key, "ES256", headers={"kid": "new"})
    assert (await run(client, signed_in(stranger))).status_code == 503


async def test_requests_during_an_outage_share_one_lookup(supabase):
    lookups = 0

    async def time_out(request: httpx.Request) -> httpx.Response:
        nonlocal lookups
        lookups += 1
        await asyncio.sleep(0.05)
        raise httpx.ConnectTimeout("too slow", request=request)

    async with httpx.AsyncClient(transport=httpx.MockTransport(time_out)) as http:
        verifier = TokenVerifier("https://project.supabase.test", http)
        parallel = [verifier.verify(supabase.token()) for _ in range(10)]
        errors = await asyncio.gather(*parallel, return_exceptions=True)
        with pytest.raises(ServiceUnavailable):
            await verifier.verify(supabase.token())

    assert [type(error) for error in errors] == [ServiceUnavailable] * 10
    assert lookups == 1


async def test_unknown_key_ids_do_not_cause_one_lookup_each(client, supabase):
    for i in range(5):
        token = jwt.encode({"sub": "x"}, supabase.signing_key, "ES256", headers={"kid": f"k{i}"})
        await run(client, signed_in(token))

    assert len(supabase.requests) == 1


# ------------------------------------------- Limits ----------------------------------------------


async def test_guests_are_limited_and_told_when_to_retry(make_client):
    client = make_client(guest_run_burst=2, guest_runs_per_hour=60)

    responses = [await run(client) for _ in range(3)]

    assert [response.status_code for response in responses] == [200, 200, 429]
    assert responses[2].headers["retry-after"] == "60"
    assert responses[2].json()["error"]["code"] == "rate_limited"


async def test_guests_cannot_escape_the_limit_with_a_forged_address(make_client):
    client = make_client(guest_run_burst=1)

    forged = [{"X-Real-IP": f"10.0.0.{i}", "X-Forwarded-For": f"10.0.0.{i}"} for i in range(2)]
    responses = [await run(client, headers) for headers in forged]

    assert [response.status_code for response in responses] == [200, 429]


async def test_behind_a_trusted_proxy_guests_are_told_apart(make_client):
    client = make_client(guest_run_burst=1, client_ip_header="X-Real-IP")

    addresses = ["203.0.113.1", "203.0.113.2", "203.0.113.1", "2001:db8::1", "2001:db8::2"]
    responses = [await run(client, {"X-Real-IP": address}) for address in addresses]

    # The last two share an IPv6 /64, which is one customer.
    assert [response.status_code for response in responses] == [200, 200, 429, 200, 429]


async def test_users_are_limited_by_account(make_client, supabase):
    client = make_client(user_run_burst=1, guest_run_burst=1)

    users = [supabase.token("a"), supabase.token("b"), supabase.token("a")]
    responses = [await run(client, signed_in(token)) for token in users]

    assert [response.status_code for response in responses] == [200, 200, 429]


@pytest.mark.parametrize(("others", "status"), [(5, 200), (6, 422)])
async def test_a_document_can_come_in_six_images(client, others, status):
    canvas = {"moreSnapshots": [{**SNAPSHOT}] * others, "isComplete": False}

    response = await client.post("/api/agent/runs", json=run_payload(version=2, canvas=canvas))

    assert response.status_code == status


@pytest.mark.parametrize("chunked", [False, True])
async def test_oversized_bodies_are_refused(make_client, chunked):
    client = make_client(max_request_bytes=1_000)
    body = json.dumps(run_payload(instruction="x" * 3_000)).encode()

    async def chunks():
        for start in range(0, len(body), 500):
            yield body[start : start + 500]

    response = await client.post(
        "/api/agent/runs",
        content=chunks() if chunked else body,
        headers={"Content-Type": "application/json"},
    )

    assert response.status_code == 413


async def test_an_oversized_upload_is_read_to_its_end_so_the_browser_gets_the_answer(make_client):
    client = make_client(max_request_bytes=1_000)
    sent = []

    async def chunks():
        for i in range(10):
            sent.append(i)
            yield b"x" * 500

    response = await client.post(
        "/api/agent/runs", content=chunks(), headers={"Content-Type": "application/json"}
    )

    assert response.status_code == 413
    assert len(sent) == 10


async def test_a_refused_caller_costs_no_parsing(make_client, monkeypatch):
    client = make_client(guest_run_burst=1)
    await run(client)
    parsed = []
    monkeypatch.setattr(run_upload, "_parse", parsed.append)
    sent = []

    async def chunks():
        for i in range(10):
            sent.append(i)
            yield b"x" * 500

    response = await client.post("/api/agent/runs", content=chunks())

    assert response.status_code == 429
    assert parsed == []
    assert len(sent) == 10, "read to its end, so that the browser gets the answer"


async def test_only_runs_may_be_large(client, supabase):
    response = await client.put(
        "/api/credentials/openrouter",
        json={"apiKey": "x" * 20_000},
        headers=signed_in(supabase.token()),
    )

    assert response.status_code == 413


@pytest.mark.parametrize(
    "body",
    [
        b'{"history": [' + b"{}," * 100_000 + b"{}]}",
        b"{" + b",".join(b'"key%d": 1' % i for i in range(1_000)) + b"}",
        b'{"history": ' + b"[" * 100_000,
        b"not json",
        b"",
    ],
    ids=["many values", "many problems", "deep nesting", "no JSON", "empty"],
)
async def test_malformed_bodies_get_a_short_answer(client, body):
    response = await client.post(
        "/api/agent/runs", content=body, headers={"Content-Type": "application/json"}
    )

    assert response.status_code == 422
    assert len(response.text) < 500


async def test_other_websites_cannot_start_runs_without_asking_the_browser(client):
    body = json.dumps(run_payload())

    response = await client.post(
        "/api/agent/runs", content=body, headers={"Content-Type": "text/plain"}
    )

    assert response.status_code == 422


async def test_an_upload_that_never_ends_gives_its_slot_back(client, monkeypatch):
    monkeypatch.setattr(run_upload, "UPLOAD_TIMEOUT_S", 0.05)

    async def slow():
        yield b"{"
        await asyncio.sleep(0.2)
        yield b"}"

    for _ in range(2):
        response = await client.post(
            "/api/agent/runs", content=slow(), headers={"Content-Type": "application/json"}
        )
        assert response.status_code == 503


# ------------------------------------------ User keys --------------------------------------------

SECRET = "sk-or-v1-very-secret"
OWN_KEY_HEADERS = {"X-InnKI-Provider": "openrouter", "X-InnKI-Api-Key": SECRET}
CUSTOM_HEADERS = {
    "X-InnKI-Provider": "custom",
    "X-InnKI-Api-Key": SECRET,
    "X-InnKI-Base-Url": "https://ai.example/v1",
}


async def test_a_guests_key_is_used_for_the_run(client, gateway):
    await run(client, OWN_KEY_HEADERS, model="claude-haiku-5-5")

    assert gateway.opened == [("claude-haiku-5-5", {"openrouter": AccountKey(SECRET)})]


@pytest.mark.parametrize(
    "headers",
    [
        {"X-InnKI-Provider": "openrouter"},
        {"X-InnKI-Api-Key": SECRET},
        {"X-InnKI-Provider": "unheard-of", "X-InnKI-Api-Key": SECRET},
        {"X-InnKI-Provider": "openrouter", "X-InnKI-Api-Key": "two words"},
        {"X-InnKI-Provider": "custom", "X-InnKI-Api-Key": SECRET},
        {**CUSTOM_HEADERS, "X-InnKI-Base-Url": "http://ai.example/v1"},
        {**CUSTOM_HEADERS, "X-InnKI-Base-Url": "https://user:pass@ai.example/v1"},
    ],
)
async def test_incomplete_key_headers_are_refused(client, headers):
    assert (await run(client, headers)).status_code == 422


async def test_a_stored_key_is_encrypted_and_used_for_the_owners_runs_only(
    client, gateway, supabase
):
    owner, other = signed_in(supabase.token("owner")), signed_in(supabase.token("other"))

    saved = await client.put("/api/credentials/openrouter", json={"apiKey": SECRET}, headers=owner)
    await run(client, owner)
    await run(client, other)

    assert saved.status_code == 200
    assert SECRET not in saved.text
    assert SECRET not in str(supabase.rows)
    assert [keys for _, keys in gateway.opened] == [{"openrouter": AccountKey(SECRET)}, {}]


async def test_credentials_can_be_listed_replaced_and_deleted(client, supabase):
    user = signed_in(supabase.token())
    path = "/api/credentials/openrouter"
    for key in ("first-key", "second-key"):
        await client.put(path, json={"apiKey": key}, headers=user)

    listed = (await client.get("/api/credentials", headers=user)).json()["credentials"]
    assert listed[0] == {
        "provider": "openrouter",
        "connected": True,
        "updatedAt": "2026-12-22T10:00:00+00:00",
    }
    assert [entry["connected"] for entry in listed[1:]] == [False] * 9

    assert (await client.delete(path, headers=user)).status_code == 204
    assert supabase.rows == {}


async def test_the_address_of_a_custom_service_is_stored_with_its_key(client, supabase, gateway):
    user = signed_in(supabase.token())
    path = "/api/credentials/custom"
    body = {"apiKey": SECRET, "baseUrl": " https://ai.example/v1/chat/completions"}

    assert (await client.put(path, json={"apiKey": SECRET}, headers=user)).status_code == 422
    saved = await client.put(path, json=body, headers=user)
    await run(client, user, model="own:custom:llama-4")

    assert saved.json()["baseUrl"] == "https://ai.example/v1"
    key = AccountKey(SECRET, "https://ai.example/v1")
    assert gateway.opened == [("own:custom:llama-4", {"custom": key})]


async def test_a_stored_address_is_checked_again_because_users_can_change_their_rows(
    client, supabase, gateway
):
    user = signed_in(supabase.token())
    body = {"apiKey": SECRET, "baseUrl": "https://ai.example/v1"}
    await client.put("/api/credentials/custom", json=body, headers=user)
    ciphertext, _ = supabase.rows["user-1", "custom"]
    supabase.rows["user-1", "custom"] = (ciphertext, "http://localhost:8000")

    await run(client, user)

    assert gateway.opened == [("auto", {})]


async def test_guests_cannot_store_keys(client):
    response = await client.put("/api/credentials/openrouter", json={"apiKey": SECRET})

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "sign_in_required"


async def test_runs_continue_when_stored_keys_cannot_be_read(client, supabase, gateway):
    user = signed_in(supabase.token())
    await run(client, user)  # caches the signing keys
    supabase.is_down = True

    response = await run(client, user)

    assert response.status_code == 200
    assert gateway.opened[-1][1] == {}
    assert "the shared AI of InnKI answers" in response.text, "somebody else pays now"


# ------------------------------------------ Own models -------------------------------------------


async def test_own_models_are_listed_with_the_key_of_the_caller(client, gateway):
    response = await client.get("/api/own-models/custom", headers=CUSTOM_HEADERS)

    assert response.json() == {"models": [{"id": "llama-4", "label": "Llama 4"}]}
    assert gateway.listed == [("custom", AccountKey(SECRET, "https://ai.example/v1"))]


async def test_own_models_need_a_connected_account(client):
    response = await client.get("/api/own-models/openai", headers=OWN_KEY_HEADERS)

    assert response.status_code == 422
    assert response.json()["error"]["message"] == "OpenAI is not connected."


async def test_a_service_that_fails_is_named_and_never_quoted(client, gateway):
    gateway.list_error = LLMError("bad_key", 401)

    response = await client.get("/api/own-models/openrouter", headers=OWN_KEY_HEADERS)

    assert response.status_code == 502
    assert response.json()["error"] == {
        "code": "provider_failed",
        "message": "OpenRouter did not accept your key. Reconnect it in the settings.",
    }


async def test_nobody_can_use_this_server_to_flood_a_service(client):
    statuses = [
        (await client.get("/api/own-models/custom", headers=CUSTOM_HEADERS)).status_code
        for _ in range(31)
    ]

    assert statuses == [200] * 30 + [429]


# -------------------------------------- Models, errors, CORS --------------------------------------


async def test_models_say_whether_the_caller_can_choose_them(client, supabase):
    user = signed_in(supabase.token())
    await client.put("/api/credentials/openrouter", json={"apiKey": SECRET}, headers=user)

    as_guest = (await client.get("/api/models")).json()
    as_user = (await client.get("/api/models", headers=user)).json()

    available = {model["id"]: model["available"] for model in as_guest["models"]}
    assert available["free"] is True
    assert available["claude-opus-5-6"] is False
    assert all(model["available"] for model in as_user["models"])


async def test_free_models_name_their_service_also_without_a_key(client):
    models = {model["id"]: model for model in (await client.get("/api/models")).json()["models"]}

    assert models["free-cloudflare-gemma-4-26b"] == {
        "id": "free-cloudflare-gemma-4-26b",
        "label": "Gemma 4 26B",
        "tier": "fast",
        "available": False,
        "isFree": True,
        "service": "Cloudflare",
        "allowance": "about 50 answers a day",
    }
    assert models["free"]["isFree"] is True
    assert "service" not in models["free"]
    assert models["claude-opus-5-6"]["isFree"] is False


async def test_a_question_to_a_model_without_its_key_is_answered_with_the_reason(client, gateway):
    gateway.open_error = ModelNotSetUp("Gemma 4 26B is not set up yet.")

    response = await run(client, model="free-cloudflare-gemma-4-26b")

    assert response.status_code == 503
    assert response.json()["error"] == {
        "code": "model_not_set_up",
        "message": "Gemma 4 26B is not set up yet.",
    }


async def test_health(client):
    assert (await client.get("/api/health")).json() == {"status": "ok"}


async def test_invalid_requests_name_the_field_but_do_not_echo_the_content(client):
    payload = run_payload(instruction="")
    payload["canvas"]["snapshot"]["mediaType"] = "top secret drawing"

    response = await client.post("/api/agent/runs", json=payload)

    assert response.status_code == 422
    assert "instruction" in response.json()["error"]["message"]
    assert "top secret drawing" not in response.text


async def test_only_the_app_may_call_from_a_browser(client):
    def preflight(origin: str):
        headers = {
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,x-innki-api-key,x-innki-base-url,"
            "x-innki-provider",
        }
        return client.options("/api/agent/runs", headers=headers)

    assert (await preflight("https://app.test")).status_code == 200
    assert (await preflight("https://evil.test")).status_code == 400


def test_logged_exceptions_do_not_reveal_their_message():
    def fail(message: str) -> None:
        try:
            raise ValueError(message)
        except ValueError as cause:
            raise RuntimeError(message) from cause

    prompt = "-".join(["secret", "prompt"])  # so that the quoted source line does not match
    try:
        fail(prompt)
    except RuntimeError as error:
        info = (type(error), error, error.__traceback__)
    record = logging.LogRecord("x", logging.ERROR, __file__, 1, "Crashed", (), info)

    output = SafeFormatter("%(message)s").format(record)

    assert "RuntimeError" in output
    assert "ValueError" in output
    assert __file__ in output
    assert prompt not in output
