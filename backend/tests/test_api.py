"""The HTTP surface: streaming, sign-in, limits, credentials and error shapes."""

import json
import logging
import time

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec

from app.core.logging import SafeFormatter
from tests.fakes import ScriptedProvider, run_payload, turn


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

    response = await client.post("/api/agent/runs", content=chunks())

    assert response.status_code == 413
    assert len(sent) == 10


# ------------------------------------------ User keys --------------------------------------------

SECRET = "sk-or-v1-very-secret"
OWN_KEY_HEADERS = {"X-InnKI-Provider": "openrouter", "X-InnKI-Api-Key": SECRET}


async def test_a_guests_key_is_used_for_the_run(client, gateway):
    await run(client, OWN_KEY_HEADERS, model="claude-haiku-5-5")

    assert gateway.opened == [("claude-haiku-5-5", {"openrouter": SECRET})]


@pytest.mark.parametrize(
    "headers",
    [
        {"X-InnKI-Provider": "openrouter"},
        {"X-InnKI-Api-Key": SECRET},
        {"X-InnKI-Provider": "groq", "X-InnKI-Api-Key": SECRET},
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
    assert [keys for _, keys in gateway.opened] == [{"openrouter": SECRET}, {}]


async def test_credentials_can_be_listed_replaced_and_deleted(client, supabase):
    user = signed_in(supabase.token())
    path = "/api/credentials/openrouter"
    for key in ("first-key", "second-key"):
        await client.put(path, json={"apiKey": key}, headers=user)

    listed = await client.get("/api/credentials", headers=user)
    assert listed.json() == {
        "credentials": [
            {
                "provider": "openrouter",
                "connected": True,
                "updatedAt": "2026-12-22T10:00:00+00:00",
            },
            {"provider": "anthropic", "connected": False},
        ]
    }

    assert (await client.delete(path, headers=user)).status_code == 204
    assert supabase.rows == {}


async def test_guests_cannot_store_keys(client):
    response = await client.put("/api/credentials/openrouter", json={"apiKey": SECRET})

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "sign_in_required"


async def test_runs_continue_when_stored_keys_cannot_be_read(client, supabase, gateway):
    user = signed_in(supabase.token())
    await run(client, user)  # caches the signing keys
    supabase.is_down = True

    assert (await run(client, user)).status_code == 200
    assert gateway.opened[-1][1] == {}


# -------------------------------------- Models, errors, CORS --------------------------------------


async def test_models_say_whether_this_server_can_run_them(client):
    body = (await client.get("/api/models")).json()

    assert body["defaultModel"] == "auto"
    assert {model["id"]: model["available"] for model in body["models"]} == {
        "claude-opus-5-6": False,
        "claude-sonnet-5-6": False,
        "claude-haiku-5-5": False,
        "claude-fable-5-2": False,
        "free": True,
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
            "Access-Control-Request-Headers": "authorization,x-innki-api-key,x-innki-provider",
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
