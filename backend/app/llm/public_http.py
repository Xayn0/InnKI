import asyncio
import ipaddress
import socket
import ssl
from collections.abc import AsyncIterator, Awaitable, Callable, Iterable, Iterator
from contextlib import contextmanager
from http.cookiejar import CookieJar, DefaultCookiePolicy
from typing import Any

import httpcore2
import httpx2

from app.core.errors import InvalidRequest

MAX_RESPONSE_BYTES = 12_000_000
MAX_PART_BYTES = 1_000_000
MAX_CONNECTIONS = 50

GLOBAL_IPV6 = ipaddress.IPv6Network("2000::/3")

Resolve = Callable[[str, int], Awaitable[list[str]]]


def check_base_url(text: str) -> str:
    try:
        url = httpx2.URL(text.strip())
    except httpx2.InvalidURL as error:
        raise InvalidRequest("This is not a valid address.") from error
    if url.scheme != "https" or not url.host:
        raise InvalidRequest("The address of your AI service has to start with https://.")
    if url.userinfo or url.query or url.fragment:
        raise InvalidRequest("Enter only the address of your AI service, such as https://host/v1.")
    if url.port is not None and not 1024 <= url.port <= 65535:
        raise InvalidRequest("The address of your AI service has a port that is not allowed.")
    address = str(url.copy_with(query=None, fragment=None))
    return address.rstrip("/").removesuffix("/chat/completions")


def no_cookies() -> CookieJar:
    return CookieJar(DefaultCookiePolicy(allowed_domains=[]))


def create_public_client(
    timeout: httpx2.Timeout, network: httpcore2.AsyncNetworkBackend | None = None
) -> httpx2.AsyncClient:
    return httpx2.AsyncClient(
        transport=_PublicTransport(network or PublicNetwork()),
        timeout=timeout,
        cookies=no_cookies(),
        follow_redirects=False,
        trust_env=False,
        headers={"Accept-Encoding": "identity"},
    )


def is_public(address: str) -> bool:
    ip = ipaddress.ip_address(address)
    if isinstance(ip, ipaddress.IPv4Address):
        return ip.is_global and not ip.is_multicast
    return ip in GLOBAL_IPV6 and ip.is_global and ip.sixtofour is None


async def _look_up(host: str, port: int) -> list[str]:
    found = await asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return [str(address[0]) for *_, address in found]


class PublicNetwork(httpcore2.AsyncNetworkBackend):
    MAX_ATTEMPTS = 3

    def __init__(
        self,
        resolve: Resolve = _look_up,
        connector: httpcore2.AsyncNetworkBackend | None = None,
    ) -> None:
        self._resolve = resolve
        self._connector = connector or httpcore2.AnyIOBackend()

    async def connect_tcp(
        self,
        host: str,
        port: int,
        timeout: float | None = None,
        local_address: str | None = None,
        socket_options: Iterable[Any] | None = None,
    ) -> httpcore2.AsyncNetworkStream:
        failure = httpcore2.ConnectError("No public address could be reached.")
        try:
            async with asyncio.timeout(timeout):
                addresses = await self._resolve(host, port)
        except (OSError, UnicodeError) as error:
            raise failure from error
        if not addresses or not all(map(is_public, addresses)):
            raise failure
        candidates = sorted(dict.fromkeys(addresses), key=lambda address: ":" in address)
        for address in candidates[: self.MAX_ATTEMPTS]:
            try:
                return await self._connector.connect_tcp(
                    address, port, timeout, local_address, socket_options
                )
            except httpcore2.ConnectError:
                continue
        raise failure

    async def sleep(self, seconds: float) -> None:
        await self._connector.sleep(seconds)


class _PublicTransport(httpx2.AsyncBaseTransport):
    def __init__(self, network: httpcore2.AsyncNetworkBackend) -> None:
        self._pool = httpcore2.AsyncConnectionPool(
            ssl_context=ssl.create_default_context(),
            max_connections=MAX_CONNECTIONS,
            keepalive_expiry=5.0,
            network_backend=network,
        )

    async def handle_async_request(self, request: httpx2.Request) -> httpx2.Response:
        url = request.url
        if url.scheme != "https":
            raise httpx2.UnsupportedProtocol("Only https is allowed.")
        with _as_httpx_errors():
            response = await self._pool.handle_async_request(
                httpcore2.Request(
                    method=request.method,
                    url=httpcore2.URL(
                        scheme=url.raw_scheme, host=url.raw_host, port=url.port, target=url.raw_path
                    ),
                    headers=request.headers.raw,
                    content=request.stream,
                    extensions=request.extensions,
                )
            )
        headers = httpx2.Headers(response.headers)
        stream = _LimitedStream(response.stream)
        if headers.get("Content-Encoding", "identity") != "identity":
            await stream.aclose()
            raise httpx2.DecodingError("The answer is compressed, which was not asked for.")
        return httpx2.Response(
            response.status, headers=headers, stream=stream, extensions=response.extensions
        )

    async def aclose(self) -> None:
        await self._pool.aclose()


class _LimitedStream(httpx2.AsyncByteStream):
    def __init__(self, stream: Any) -> None:
        self._stream = stream

    async def __aiter__(self) -> AsyncIterator[bytes]:
        total = part = 0
        with _as_httpx_errors():
            async for chunk in self._stream:
                total += len(chunk)
                end = max(chunk.rfind(b"\n\n"), chunk.rfind(b"\r\n\r\n"))
                part = part + len(chunk) if end < 0 else len(chunk) - end
                if total > MAX_RESPONSE_BYTES or part > MAX_PART_BYTES:
                    raise httpx2.ReadError("The answer is too large.")
                yield chunk

    async def aclose(self) -> None:
        await self._stream.aclose()


@contextmanager
def _as_httpx_errors() -> Iterator[None]:
    try:
        yield
    except httpcore2.TimeoutException as error:
        raise httpx2.ReadTimeout("The service took too long.") from error
    except (httpcore2.NetworkError, httpcore2.ProtocolError) as error:
        raise httpx2.NetworkError("The connection failed.") from error
