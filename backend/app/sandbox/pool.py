"""Pre-warmed worker processes, and the pool that hands jobs to them.

Each running job owns one worker and one thread that waits for it, so the event loop never blocks.
Plain ``subprocess`` is used instead of ``multiprocessing`` or ``asyncio`` subprocesses: the child
gets an environment we choose, and it works on every event loop (Uvicorn's reload mode on Windows
uses one without subprocess support).
"""

import asyncio
import json
import logging
import os
import subprocess
import sys
import threading
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from pathlib import Path
from typing import Any

from .errors import SandboxError
from .limits import (
    MAX_JOBS_PER_WORKER,
    MAX_PENDING_JOBS,
    MAX_RESPONSE_BYTES,
    WORKER_COUNT,
    WORKER_STARTUP_TIMEOUT_S,
)

logger = logging.getLogger(__name__)

BACKEND_ROOT = Path(__file__).resolve().parents[2]

# Everything else, API keys above all, stays out of the workers.
INHERITED_VARIABLES = ("SYSTEMROOT", "LD_LIBRARY_PATH", "LANG", "LC_ALL")

# On Windows, a process started while another one is starting would inherit its pipe and keep it
# open, and we would never notice the other's death. Starting them one at a time prevents that.
_spawn_lock = threading.Lock()


class Worker:
    """One child process. Not thread-safe: the pool gives it to one job at a time."""

    def __init__(self) -> None:
        with _spawn_lock:
            self._process = subprocess.Popen(
                [sys.executable, "-m", "app.sandbox.worker"],
                cwd=BACKEND_ROOT,
                env={name: os.environ[name] for name in INHERITED_VARIABLES if name in os.environ},
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
            )
        self._startup_lock = threading.Lock()
        self._is_ready = False
        self._jobs_done = 0

    @property
    def is_usable(self) -> bool:
        return self._process.poll() is None and self._jobs_done < MAX_JOBS_PER_WORKER

    def wait_until_ready(self) -> None:
        with self._startup_lock:
            if not self._is_ready:
                self._receive(WORKER_STARTUP_TIMEOUT_S, "The compute engine did not start.")
                self._is_ready = True

    def run(self, job: dict[str, Any], timeout_s: float) -> dict[str, Any]:
        """Run one job. Raises SandboxError, and kills the worker, when it takes too long."""
        self.wait_until_ready()
        self._jobs_done += 1
        with suppress(OSError):  # If the worker is dead, reading its answer reports that.
            self._process.stdin.write(json.dumps({**job, "timeout_s": timeout_s}).encode() + b"\n")
            self._process.stdin.flush()
        return self._receive(
            timeout_s,
            f"Stopped after {timeout_s:g} s. Use smaller input, or a numeric method such as "
            "N(...) or nsolve(...).",
        )

    def _receive(self, timeout_s: float, timeout_message: str) -> dict[str, Any]:
        timed_out = threading.Event()

        def stop() -> None:
            timed_out.set()
            self._process.kill()

        timer = threading.Timer(timeout_s, stop)
        timer.start()
        try:
            line = self._process.stdout.readline(MAX_RESPONSE_BYTES)
        finally:
            timer.cancel()
        is_complete = line.endswith(b"\n")
        if timed_out.is_set() or not is_complete:
            self.kill()  # Also when the answer arrived just as the timer fired.
        if is_complete:
            return json.loads(line)
        if timed_out.is_set():
            raise SandboxError(timeout_message)
        raise SandboxError("The calculation needed too much memory. Use smaller input.")

    def kill(self) -> None:
        """End the process. Safe while another thread waits in ``run``, which then fails."""
        self._process.kill()
        self._process.wait()

    def close(self) -> None:
        """End the process and release its pipes. Only for the thread that owns the worker."""
        self.kill()
        with suppress(OSError):
            self._process.stdin.close()
        self._process.stdout.close()


class WorkerPool:
    """A fixed number of workers with a bounded queue in front of them."""

    def __init__(self, size: int = WORKER_COUNT, max_pending: int = MAX_PENDING_JOBS) -> None:
        self._workers = [Worker() for _ in range(size)]
        # There are as many threads as workers, so a running job always finds an idle one.
        self._idle = deque(self._workers)
        self._threads = ThreadPoolExecutor(size, thread_name_prefix="sandbox")
        self._slots = threading.BoundedSemaphore(max_pending)
        self._replace_lock = threading.Lock()
        self._is_closed = False

    def wait_until_ready(self) -> None:
        for worker in self._workers:
            worker.wait_until_ready()

    async def run(self, job: dict[str, Any], timeout_s: float) -> dict[str, Any]:
        """Queue a job. ``timeout_s`` starts counting when a worker picks it up."""
        if not self._slots.acquire(blocking=False):
            raise SandboxError("The compute engine is busy. Try again in a few seconds.")
        try:
            future = self._threads.submit(self._run_on_idle_worker, job, timeout_s)
        except RuntimeError:  # The executor was shut down.
            self._slots.release()
            raise SandboxError("The compute engine is shutting down.") from None
        # A callback rather than `finally`: a cancelled caller leaves its job running.
        future.add_done_callback(lambda _: self._slots.release())
        return await asyncio.wrap_future(future)

    def _run_on_idle_worker(self, job: dict[str, Any], timeout_s: float) -> dict[str, Any]:
        worker = self._idle.popleft()
        try:
            if not worker.is_usable:
                worker = self._replace(worker)
            return worker.run(job, timeout_s)
        finally:
            if worker.is_usable:
                self._idle.appendleft(worker)
            else:
                # Replace now rather than on the next job, and queue behind the warm workers. If
                # that fails, the dead worker goes back, and the next job to get it tries again.
                with suppress(SandboxError):
                    worker = self._replace(worker)
                self._idle.append(worker)

    def _replace(self, worker: Worker) -> Worker:
        with self._replace_lock:
            if self._is_closed:
                raise SandboxError("The compute engine is shutting down.")
            worker.close()
            try:
                replacement = Worker()
            except OSError as error:
                logger.warning("A compute worker could not be started: %s", error)
                raise SandboxError("The compute engine is not available right now.") from error
            self._workers[self._workers.index(worker)] = replacement
        return replacement

    def close(self) -> None:
        """Kill all workers. Running and queued jobs fail with a SandboxError."""
        with self._replace_lock:
            self._is_closed = True
        for worker in self._workers:
            worker.kill()
        self._threads.shutdown()
        for worker in self._workers:
            worker.close()
