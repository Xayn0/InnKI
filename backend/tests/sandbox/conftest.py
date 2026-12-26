import asyncio
from collections.abc import Iterator

import pytest

from app.sandbox import Sandbox


@pytest.fixture(scope="session")
def sandbox() -> Iterator[Sandbox]:
    sandbox = Sandbox()
    asyncio.run(sandbox.start())
    yield sandbox
    asyncio.run(sandbox.aclose())
