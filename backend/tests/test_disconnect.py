"""A client that goes away must not keep a model running. Needs a real server and real sockets."""

import asyncio

import httpx
import uvicorn

from app.llm.types import TextDelta, TurnStarted
from tests.fakes import ScriptedProvider, run_payload


class EndlessProvider(ScriptedProvider):
    """Talks until it is stopped."""

    def __init__(self) -> None:
        super().__init__()
        self.stopped = asyncio.Event()

    async def stream(self, request):
        try:
            yield TurnStarted()
            while True:
                yield TextDelta("and so on ")
                await asyncio.sleep(0.01)
        finally:
            self.stopped.set()


async def test_disconnecting_stops_the_model(make_app, gateway):
    gateway.provider = provider = EndlessProvider()
    server = uvicorn.Server(uvicorn.Config(make_app(), port=0, lifespan="off", log_config=None))
    serving = asyncio.create_task(server.serve())
    while not server.started:
        await asyncio.sleep(0.01)
    port = server.servers[0].sockets[0].getsockname()[1]

    try:
        url = f"http://127.0.0.1:{port}/api/agent/runs"
        async with (
            httpx.AsyncClient() as client,
            client.stream("POST", url, json=run_payload()) as response,
        ):
            async for line in response.aiter_lines():
                if "message.delta" in line:
                    break
            assert not provider.stopped.is_set()

        await asyncio.wait_for(provider.stopped.wait(), timeout=5)
    finally:
        server.should_exit = True
        await serving
