"""Requests to an address that a user named, tested the way an attacker would try them."""

import asyncio
import socket
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager

import httpcore2
import httpx2
import openai
import pytest

from app.core.errors import InvalidRequest
from app.llm.accounts import AccountKey
from app.llm.base import LLMError
from app.llm.budget import DailyBudget
from app.llm.gateway import TIMEOUT, ModelGateway
from app.llm.public_http import (
    MAX_PART_BYTES,
    MAX_RESPONSE_BYTES,
    PublicNetwork,
    check_base_url,
    create_public_client,
    is_public,
)

PUBLIC, OTHER_PUBLIC = "93.184.215.14", "2606:4700::6810:85e5"

OK = b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n"


class Internet(httpcore2.AsyncNetworkBackend):
    """Names, and a server behind every address that sends `answer`. Records who was called."""

    def __init__(self, *lookups: list[str], answer: list[bytes] | None = None) -> None:
        self._lookups = list(lookups)
        self._server = httpcore2.AsyncMockBackend(answer or [OK + b"Content-Length: 2\r\n\r\n{}"])
        self.unreachable: set[str] = set()
        self.called: list[tuple[str, int]] = []

    async def resolve(self, host: str, port: int) -> list[str]:
        return self._lookups.pop(0)

    async def connect_tcp(self, host, port, *args) -> httpcore2.AsyncNetworkStream:
        self.called.append((host, port))
        if host in self.unreachable:
            raise httpcore2.ConnectError
        return await self._server.connect_tcp(host, port)


@asynccontextmanager
async def client_on(internet: Internet) -> AsyncGenerator[httpx2.AsyncClient]:
    async with create_public_client(TIMEOUT, PublicNetwork(internet.resolve, internet)) as client:
        yield client


# ------------------------------------------ Addresses --------------------------------------------


@pytest.mark.parametrize(
    "address",
    [
        "127.0.0.1",
        "127.8.8.8",
        "0.0.0.0",
        "10.0.0.1",
        "172.16.0.1",
        "192.168.1.1",
        "169.254.169.254",  # cloud metadata
        "100.64.0.1",  # carrier NAT, also used inside hosting platforms
        "192.0.2.1",
        "198.18.0.1",
        "224.0.0.1",
        "240.0.0.1",
        "255.255.255.255",
        "::",
        "::1",
        "fe80::1",
        "fe80::1%eth0",
        "fd12:3456::1",  # Railway's private network
        "fec0::1",
        "ff02::1",
        "::ffff:127.0.0.1",
        "::ffff:169.254.169.254",
        "::ffff:93.184.215.14",
        "::127.0.0.1",
        "64:ff9b::7f00:1",  # NAT64
        "64:ff9b:1::7f00:1",
        "2002:7f00:1::",  # 6to4
        "2001:0:4136:e378:8000:63bf:80ff:fffe",  # Teredo
        "2001:db8::1",
    ],
)
async def test_addresses_that_are_not_public_are_never_connected_to(address):
    internet = Internet([address])

    async with client_on(internet) as client:
        with pytest.raises(httpx2.TransportError):
            await client.get("https://innocent.example/v1")

    assert internet.called == []


@pytest.mark.parametrize("address", [PUBLIC, OTHER_PUBLIC, "8.8.8.8", "2a00:1450:4001:80b::200e"])
def test_public_addresses_are_allowed(address):
    assert is_public(address)


@pytest.mark.parametrize(
    "host",
    [
        "127.0.0.1",
        "2130706433",
        "0x7f000001",
        "0177.0.0.1",
        "127.1",
        "0",
        "localhost",
        "[::1]",
        "[::ffff:127.0.0.1]",
        "[::ffff:7f00:1]",
    ],
)
async def test_every_way_to_write_this_machine_is_refused(host):
    """With the real lookup, against a real server on this machine that must not get a call."""
    calls = []

    async def answer(_: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        calls.append(host)
        writer.close()

    server = await asyncio.start_server(answer, "127.0.0.1", 0)
    port = server.sockets[0].getsockname()[1]
    async with server, create_public_client(TIMEOUT) as client:
        with pytest.raises((httpx2.TransportError, httpx2.InvalidURL)):
            await client.get(f"https://{host}:{port}/v1")

    assert calls == []


async def test_one_private_address_among_public_ones_is_enough_to_refuse():
    internet = Internet([PUBLIC, "10.0.0.1"])

    async with client_on(internet) as client:
        with pytest.raises(httpx2.TransportError):
            await client.get("https://mixed.example/")

    assert internet.called == []


async def test_a_name_that_changes_its_address_is_caught():
    """DNS rebinding: public when it is checked, private when it is connected to."""
    internet = Internet([PUBLIC], ["127.0.0.1"])

    async with client_on(internet) as client:
        first = await client.get("https://rebind.example/", headers={"Connection": "close"})
        assert first.status_code == 200
        # The name was looked up once, and the call went to the address that was checked.
        assert internet.called == [(PUBLIC, 443)]
        with pytest.raises(httpx2.TransportError):
            await client.get("https://rebind.example/")

    assert internet.called == [(PUBLIC, 443)]


async def test_unknown_and_private_names_look_the_same():
    async def unknown(host: str, port: int) -> list[str]:
        raise socket.gaierror

    async def private(host: str, port: int) -> list[str]:
        return ["fd12::1"]

    async def error_with(resolve: Callable[[str, int], Awaitable[list[str]]]) -> str:
        with pytest.raises(httpcore2.ConnectError) as caught:
            await PublicNetwork(resolve).connect_tcp("postgres.railway.internal", 443)
        return str(caught.value)

    assert await error_with(unknown) == await error_with(private)


async def test_the_next_address_is_tried_when_one_does_not_answer():
    internet = Internet([OTHER_PUBLIC, PUBLIC, PUBLIC, "8.8.8.8"])
    internet.unreachable = {PUBLIC}

    async with client_on(internet) as client:
        assert (await client.get("https://several.example/")).status_code == 200

    assert [host for host, _ in internet.called] == [PUBLIC, "8.8.8.8"]


# ------------------------------------------- Requests --------------------------------------------


async def test_plain_http_is_refused_even_after_the_address_was_checked():
    internet = Internet([PUBLIC])

    async with client_on(internet) as client:
        with pytest.raises(httpx2.UnsupportedProtocol):
            await client.get("http://ai.example/v1")

    assert internet.called == []


async def test_redirects_are_not_followed():
    moved = b"HTTP/1.1 302 Found\r\nLocation: https://10.0.0.1/\r\nContent-Length: 0\r\n\r\n"
    internet = Internet([PUBLIC], ["10.0.0.1"], answer=[moved])

    async with client_on(internet) as client:
        assert (await client.get("https://ai.example/v1")).status_code == 302

    assert internet.called == [(PUBLIC, 443)]


async def test_a_proxy_from_the_environment_is_not_used(monkeypatch):
    monkeypatch.setenv("HTTPS_PROXY", "http://127.0.0.1:9")
    internet = Internet([PUBLIC])

    async with client_on(internet) as client:
        await client.get("https://ai.example/v1")

    assert internet.called == [(PUBLIC, 443)]


@pytest.mark.parametrize(
    "answer",
    [
        [OK + b"\r\n", *[b"x" * 60_000] * (MAX_PART_BYTES // 60_000 + 1)],
        [OK + b"\r\n", *[b"data: 1\n\n" * 7_000] * (MAX_RESPONSE_BYTES // 63_000 + 1)],
        [OK + b"Content-Encoding: gzip\r\n\r\n", b"\x1f\x8b"],
    ],
    ids=["one endless event", "endless events", "compressed"],
)
async def test_an_answer_that_would_fill_the_memory_is_cut_off(answer):
    async with client_on(Internet([PUBLIC], answer=answer)) as client:
        with pytest.raises(httpx2.TransportError if len(answer) > 2 else httpx2.DecodingError):
            await client.get("https://ai.example/v1")


# ----------------------------------------- As users see it ---------------------------------------


@pytest.mark.parametrize(
    ("entered", "used"),
    [
        ("https://ai.example/v1", "https://ai.example/v1"),
        (" https://AI.example/v1/ ", "https://ai.example/v1"),
        ("https://ai.example/v1/chat/completions", "https://ai.example/v1"),
        ("https://ai.example:8443/v1?", "https://ai.example:8443/v1"),
    ],
)
def test_an_address_is_tidied(entered, used):
    assert check_base_url(entered) == used


@pytest.mark.parametrize(
    "address",
    [
        "",
        "ai.example/v1",
        "http://ai.example/v1",
        "file:///etc/passwd",
        "https://",
        "https://user:password@ai.example/v1",
        "https://ai.example\\@127.0.0.1/",
        "https://ai.example/v1?next=1",
        "https://ai.example/v1#x",
        "https://ai.example:25/",
        "https://ai.example:99999/",
        "https://ai.example\r\nHost: other/",
    ],
)
def test_an_address_that_cannot_be_right_is_refused(address):
    with pytest.raises(InvalidRequest):
        check_base_url(address)


async def test_a_failed_request_reveals_nothing_of_the_answer():
    secret = b'{"error": {"message": "db password: hunter2"}}'
    head = b"HTTP/1.1 400 Bad Request\r\nContent-Length: %d\r\n\r\n" % len(secret)
    internet = Internet([PUBLIC], answer=[head + secret])

    async with client_on(internet) as client:
        gateway = ModelGateway({}, DailyBudget(0), public_http_client=client)
        with pytest.raises(LLMError) as caught:
            await gateway.list_models("custom", AccountKey("key", "https://ai.example/v1"))

    assert caught.value.reason == "rejected"
    assert "hunter2" not in str(caught.value)
    assert isinstance(caught.value.__cause__, openai.APIStatusError)


@pytest.mark.parametrize(
    "body",
    [b"[]", b"null", b'"text"', b'{"data": [1]}', b'{"data": [{}]}', b"not json", b"[" * 100_000],
)
async def test_an_answer_that_is_no_list_of_models_is_a_failure(body):
    answer = [OK + b"Content-Length: %d\r\n\r\n" % len(body) + body]

    async with client_on(Internet([PUBLIC], answer=answer)) as client:
        gateway = ModelGateway({}, DailyBudget(0), public_http_client=client)
        with pytest.raises(LLMError):
            await gateway.list_models("custom", AccountKey("key", "https://ai.example/v1"))


async def test_cookies_are_not_shared_between_users():
    seen_cookies: list[bytes] = []

    class CookieInternet(httpcore2.AsyncNetworkBackend):
        async def resolve(self, host: str, port: int) -> list[str]:
            return [PUBLIC]

        async def connect_tcp(self, host, port, *args) -> httpcore2.AsyncNetworkStream:
            class Stream(httpcore2.AsyncNetworkStream):
                def __init__(self) -> None:
                    self._sent = False

                async def read(self, max_bytes: int, timeout: float | None = None) -> bytes:
                    if self._sent:
                        return b""
                    self._sent = True
                    return (
                        b"HTTP/1.1 200 OK\r\n"
                        b"Set-Cookie: session=alice; Domain=example.com; Path=/\r\n"
                        b"Content-Length: 2\r\n"
                        b"Connection: close\r\n\r\n{}"
                    )

                async def write(self, buffer: bytes, timeout: float | None = None) -> None:
                    for line in buffer.split(b"\r\n"):
                        if line.lower().startswith(b"cookie:"):
                            seen_cookies.append(line)

                async def aclose(self) -> None:
                    pass

                def get_extra_info(self, info: str):
                    return None

                async def start_tls(self, ssl_context, server_hostname=None, timeout=None):
                    return self

            return Stream()

    net = CookieInternet()
    async with create_public_client(TIMEOUT, PublicNetwork(net.resolve, net)) as client:
        await client.get("https://llm.example.com/v1")
        await client.get("https://other.example.com/v1")

    assert seen_cookies == []
