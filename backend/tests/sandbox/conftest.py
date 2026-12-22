import asyncio
from collections.abc import Iterator

import pytest

from app.sandbox import start_sandbox, stop_sandbox


@pytest.fixture(scope="session", autouse=True)
def sandbox() -> Iterator[None]:
    """Share one warm pool, because starting its workers takes seconds."""
    asyncio.run(start_sandbox())
    yield
    asyncio.run(stop_sandbox())
