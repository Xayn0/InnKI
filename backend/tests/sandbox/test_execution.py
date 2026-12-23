"""Timeouts, crashes, queueing and isolation of the worker processes."""

import asyncio
import subprocess
import time
from collections.abc import AsyncIterator
from typing import Any

import pytest

from app.sandbox import Sandbox
from app.sandbox.errors import SandboxError
from app.sandbox.pool import WorkerPool

ENDLESS = "[factorint(2**401 - 1 + 2*k) for k in range(1000)]"
ENDLESS_JOB = {"kind": "compute", "expression": ENDLESS}
JOB = {"kind": "compute", "expression": "1 + 1"}


@pytest.fixture
async def pool() -> AsyncIterator[WorkerPool]:
    pool = WorkerPool(size=1, max_pending=2)
    await asyncio.to_thread(pool.wait_until_ready)
    yield pool
    await asyncio.to_thread(pool.close)


async def test_a_hanging_calculation_is_stopped(sandbox: Sandbox) -> None:
    start = time.perf_counter()
    result = await sandbox.run_compute(ENDLESS, timeout_s=0.5)
    assert not result.ok
    assert result.error is not None
    assert "Stopped after 0.5 s" in result.error
    assert time.perf_counter() - start < 3


async def test_other_calculations_continue_while_one_hangs(sandbox: Sandbox) -> None:
    hanging = asyncio.create_task(sandbox.run_compute(ENDLESS, timeout_s=8))
    await asyncio.sleep(0.2)
    results = [await sandbox.run_compute(f"{n}**2") for n in range(20)]
    assert [result.text for result in results] == [str(n**2) for n in range(20)]
    assert not hanging.done()
    assert not (await hanging).ok


async def test_the_event_loop_stays_responsive(sandbox: Sandbox) -> None:
    hanging = asyncio.create_task(sandbox.run_compute(ENDLESS, timeout_s=1))
    longest_gap, last = 0.0, time.perf_counter()
    while not hanging.done():
        await asyncio.sleep(0.01)
        now = time.perf_counter()
        longest_gap, last = max(longest_gap, now - last), now
    assert longest_gap < 0.5


async def test_concurrent_calls_get_their_own_answers(sandbox: Sandbox) -> None:
    results = await asyncio.gather(*(sandbox.run_compute(f"{n} + 1000") for n in range(10)))
    assert [result.text for result in results] == [str(n + 1000) for n in range(10)]


async def test_a_dead_worker_is_replaced(pool: WorkerPool) -> None:
    pool._workers[0].kill()
    assert (await pool.run(JOB, 5))["text"] == "2"


async def test_a_worker_that_cannot_be_replaced_yet_is_replaced_later(
    pool: WorkerPool, monkeypatch: pytest.MonkeyPatch
) -> None:
    def fail(*args: Any, **kwargs: Any) -> None:
        raise OSError("Cannot allocate memory")

    pool._workers[0].kill()
    with monkeypatch.context() as short_of_memory:
        short_of_memory.setattr(subprocess, "Popen", fail)
        for _ in range(2):
            with pytest.raises(SandboxError, match="not available right now"):
                await pool.run(JOB, 5)

    assert (await pool.run(JOB, 5))["text"] == "2"


async def test_a_worker_dying_mid_calculation_fails_only_that_one(pool: WorkerPool) -> None:
    running = asyncio.create_task(pool.run(ENDLESS_JOB, 10))
    await asyncio.sleep(0.3)
    pool._workers[0].kill()
    with pytest.raises(SandboxError):
        await running
    assert (await pool.run(JOB, 5))["text"] == "2"


async def test_calls_beyond_the_queue_limit_are_refused(pool: WorkerPool) -> None:
    accepted = [asyncio.create_task(pool.run(ENDLESS_JOB, 0.5)) for _ in range(2)]
    await asyncio.sleep(0.1)
    with pytest.raises(SandboxError, match="busy"):
        await pool.run(JOB, 5)
    await asyncio.gather(*accepted, return_exceptions=True)
    assert (await pool.run(JOB, 5))["text"] == "2"


async def test_a_cancelled_caller_does_not_leak_a_queue_slot(pool: WorkerPool) -> None:
    for _ in range(4):
        task = asyncio.create_task(pool.run(JOB, 5))
        await asyncio.sleep(0)
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        await asyncio.sleep(0.05)
    assert (await pool.run(JOB, 5))["text"] == "2"


async def test_closing_fails_running_calculations_promptly(pool: WorkerPool) -> None:
    running = asyncio.create_task(pool.run(ENDLESS_JOB, 20))
    await asyncio.sleep(0.2)
    start = time.perf_counter()
    await asyncio.to_thread(pool.close)
    with pytest.raises(SandboxError):
        await running
    with pytest.raises(SandboxError):
        await pool.run(JOB, 5)
    assert time.perf_counter() - start < 3


async def test_a_sandbox_only_works_between_start_and_close() -> None:
    sandbox = Sandbox()
    assert (await sandbox.run_compute("1 + 1")).error == "The compute engine is not running."
    await sandbox.start()
    assert (await sandbox.run_compute("1 + 1")).text == "2"
    await sandbox.aclose()
    assert (await sandbox.run_compute("1 + 1")).error == "The compute engine is shutting down."


def test_workers_do_not_inherit_secrets(monkeypatch: pytest.MonkeyPatch) -> None:
    environments: list[dict[str, str]] = []
    real_popen = subprocess.Popen

    def recording_popen(*args: Any, **kwargs: Any) -> Any:
        environments.append(kwargs["env"])
        return real_popen(*args, **kwargs)

    monkeypatch.setenv("SOME_API_KEY", "secret")
    monkeypatch.setattr(subprocess, "Popen", recording_popen)
    WorkerPool(size=1).close()

    [environment] = environments
    assert set(environment) <= {"SYSTEMROOT", "LD_LIBRARY_PATH", "LANG", "LC_ALL"}
