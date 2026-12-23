import asyncio
from collections.abc import Iterator

import pytest

from app.sandbox import Sandbox


@pytest.fixture(scope="session")
def sandbox() -> Iterator[Sandbox]:
    """One warm sandbox for all tests, because starting its workers takes seconds."""
    sandbox = Sandbox()
    asyncio.run(sandbox.start())
    yield sandbox
    asyncio.run(sandbox.aclose())
