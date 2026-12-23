"""Seeing and deleting an account."""

import time

import httpx
import pytest

from tests.conftest import SERVER_KEY, FakeSupabase

EMAIL = {"email": "user-1@example.com"}


def signed_in(
    supabase: FakeSupabase, minutes_ago: float = 1, method: str = "password", **claims: object
) -> dict[str, str]:
    amr = [
        {"method": "token_refresh", "timestamp": time.time()},
        {"method": method, "timestamp": time.time() - minutes_ago * 60},
    ]
    return {"Authorization": f"Bearer {supabase.token(**{'amr': amr, **claims})}"}


async def delete(client: httpx.AsyncClient, headers: dict | None = None, body: dict = EMAIL):
    return await client.request("DELETE", "/api/account", json=body, headers=headers or {})


# -------------------------------------------- Usage ----------------------------------------------


@pytest.mark.parametrize("limit", [100, None], ids=["limited", "unlimited"])
async def test_the_account_shows_plan_and_usage(client, supabase, limit):
    supabase.run_limit = limit
    supabase.runs["1"] = {"user_id": "user-1", "counts_toward_plan": True}

    response = await client.get("/api/account", headers=signed_in(supabase))

    assert response.json() == {
        "plan": {"id": "free", "name": "Free"},
        "period": {"start": "2026-12-01T00:00:00+00:00", "end": "2027-01-01T00:00:00+00:00"},
        "aiRuns": {"used": 1, "limit": limit},
        "storage": {"usedBytes": 0, "limitBytes": 104857600},
    }
    assert all(request.headers["apikey"] != SERVER_KEY for request in supabase.requests[1:])


async def test_guests_have_no_account(client):
    responses = [await client.get("/api/account"), await delete(client)]

    assert [response.status_code for response in responses] == [401, 401]
    assert responses[0].json()["error"]["code"] == "sign_in_required"


async def test_an_outage_is_reported_as_one(client, supabase):
    user = signed_in(supabase)
    await client.get("/api/account", headers=user)  # caches the signing keys
    supabase.is_down = True

    assert (await client.get("/api/account", headers=user)).status_code == 503


# ------------------------------------------- Deletion --------------------------------------------


async def test_deleting_an_account_removes_its_files_and_the_user(client, supabase):
    supabase.files = [f"user-1/{i}" for i in range(1_500)] + ["user-1/a/b", "user-10/x", "user-2/y"]

    response = await delete(client, signed_in(supabase), {"email": " USER-1@example.com "})

    assert response.status_code == 204
    assert response.content == b""
    assert supabase.files == ["user-10/x", "user-2/y"]
    assert "user-1" in supabase.deleted_users


@pytest.mark.parametrize("method", ["password", "oauth", "otp"])
async def test_any_recent_sign_in_will_do(client, supabase, method):
    assert (await delete(client, signed_in(supabase, 14, method))).status_code == 204


@pytest.mark.parametrize(
    "claims",
    [
        {"minutes_ago": 16},
        {"amr": None},
        {"amr": []},
        {"amr": [{"method": "token_refresh", "timestamp": time.time()}]},
    ],
    ids=["too long ago", "unknown", "empty", "only refreshed"],
)
async def test_an_old_sign_in_has_to_be_renewed(client, supabase, claims):
    response = await delete(client, signed_in(supabase, **claims))

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "reauthentication_required"
    assert supabase.deleted_users == set()


@pytest.mark.parametrize("email", ["user-2@example.com", "", "user-1"])
async def test_the_address_has_to_match(client, supabase, email):
    response = await delete(client, signed_in(supabase), {"email": email})

    assert response.status_code == 422
    assert supabase.deleted_users == set()


async def test_nobody_can_name_another_account(client, supabase):
    body = {**EMAIL, "userId": "user-2"}

    assert (await delete(client, signed_in(supabase), body)).status_code == 422
    assert supabase.deleted_users == set()


async def test_a_session_that_was_ended_deletes_nothing(client, supabase):
    supabase.users.clear()  # Supabase no longer knows the session

    assert (await delete(client, signed_in(supabase))).status_code == 401


async def test_the_user_stays_when_the_files_cannot_be_deleted(client, supabase, monkeypatch):
    supabase.files = ["user-1/a"]
    handle = supabase._handle_server

    def refuse_files(request: httpx.Request) -> httpx.Response:
        is_storage = "/storage/" in request.url.path and request.method == "DELETE"
        return httpx.Response(500) if is_storage else handle(request)

    monkeypatch.setattr(supabase, "_handle_server", refuse_files)

    response = await delete(client, signed_in(supabase))

    assert response.status_code == 503
    assert supabase.deleted_users == set()


async def test_files_that_arrive_during_the_deletion_go_as_well(client, supabase, monkeypatch):
    handle = supabase._handle_server

    def upload_just_before(request: httpx.Request) -> httpx.Response:
        if "/admin/users/" in request.url.path:
            supabase.files.append("user-1/late")
        return handle(request)

    monkeypatch.setattr(supabase, "_handle_server", upload_just_before)

    assert (await delete(client, signed_in(supabase))).status_code == 204
    assert supabase.files == []


async def test_without_the_server_key_nothing_is_deleted(make_client, supabase):
    client = make_client(has_server_key=False)

    assert (await delete(client, signed_in(supabase))).status_code == 503
    assert (await client.get("/api/account", headers=signed_in(supabase))).status_code == 200


async def test_usage_ignores_extra_columns(client, supabase, monkeypatch):
    usage = supabase._usage

    def with_extra(user_id: str) -> dict[str, object]:
        return {**usage(user_id), "future_field": 123}

    monkeypatch.setattr(supabase, "_usage", with_extra)
    response = await client.get("/api/account", headers=signed_in(supabase))
    assert response.status_code == 200


@pytest.mark.parametrize("body", [b"[]", b"null", b"<html>", b"[{}]", b"{}"])
async def test_usage_rejects_unreadable_answers_as_unavailable(body):
    from app.core.auth import AuthenticatedUser
    from app.core.errors import ServiceUnavailable
    from app.users.accounts import AccountService

    http = httpx.AsyncClient(
        transport=httpx.MockTransport(lambda _: httpx.Response(200, content=body))
    )
    service = AccountService("https://project.supabase.test", "anon-key", http, None)
    user = AuthenticatedUser(id="user-1", access_token="tok", signed_in_at=time.time())
    async with http:
        with pytest.raises(ServiceUnavailable):
            await service.usage(user)
