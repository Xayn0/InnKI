"""Compute sandbox: exact math on expressions written by a language model.

The expressions are untrusted. Three layers keep them harmless:

1. ``interpreter`` walks the syntax tree itself, with a curated namespace and no attribute access.
2. ``worker`` processes run it, without secrets, under a time and memory limit.
3. ``lockdown`` makes a worker refuse generated code, files, sockets and subprocesses.

This package is what the rest of the backend imports. It never loads SymPy in the API process.
"""

import asyncio
import math
from dataclasses import dataclass
from typing import Any

from . import reference
from .errors import SandboxError
from .limits import (
    MAX_ERROR_LENGTH,
    MAX_EXPRESSION_LENGTH,
    MAX_PLOT_EXPRESSIONS,
    MAX_PLOT_SAMPLES,
    MAX_TIMEOUT_S,
)
from .lockdown import hide_process_from_workers
from .pool import WorkerPool

__all__ = [
    "ComputeResult",
    "PlotSeriesData",
    "Sandbox",
    "SandboxError",
]


@dataclass(frozen=True)
class ComputeResult:
    """Either ``text`` (and usually ``latex``) of the value, or an ``error`` for the model."""

    ok: bool
    text: str
    latex: str | None
    error: str | None


@dataclass(frozen=True)
class PlotSeriesData:
    """A sampled curve. ``None`` marks a gap: outside the domain, or at a pole."""

    label: str
    points: list[tuple[float, float | None]]


class Sandbox:
    """Runs calculations in worker processes of its own, which exist from `start` to `aclose`."""

    # What the language model is told about the expressions it may write.
    COMPUTE_REFERENCE = reference.COMPUTE_REFERENCE

    def __init__(self) -> None:
        self._pool: WorkerPool | None = None

    async def start(self) -> None:
        """Start the workers and wait until they are warm."""
        hide_process_from_workers()
        self._pool = WorkerPool()
        await asyncio.to_thread(self._pool.wait_until_ready)

    async def aclose(self) -> None:
        """Stop the workers. Calculations that are still running fail."""
        if self._pool is not None:
            await asyncio.to_thread(self._pool.close)

    async def run_compute(self, expression: str, *, timeout_s: float = 5.0) -> ComputeResult:
        """Evaluate one expression. Bad input is reported in the result, never raised."""
        try:
            _check_length(expression)
            job = {"kind": "compute", "expression": expression}
            answer = await self._run(job, timeout_s)
        except SandboxError as error:
            return ComputeResult(ok=False, text="", latex=None, error=str(error))
        return ComputeResult(ok=True, text=answer["text"], latex=answer["latex"], error=None)

    async def sample_functions(
        self,
        expressions: list[str],
        x_min: float,
        x_max: float,
        *,
        samples: int = 200,
        timeout_s: float = 5.0,
    ) -> list[PlotSeriesData]:
        """Sample functions of x at evenly spaced points. ``timeout_s`` covers all of them together.

        Raises SandboxError, naming the expression, when one cannot be plotted.
        """
        if not 1 <= len(expressions) <= MAX_PLOT_EXPRESSIONS:
            raise SandboxError(f"Plot between 1 and {MAX_PLOT_EXPRESSIONS} expressions at once.")
        if not (math.isfinite(x_min) and math.isfinite(x_max) and x_min < x_max):
            raise SandboxError("The plot range needs finite bounds with x_min < x_max.")
        if not 2 <= samples <= MAX_PLOT_SAMPLES:
            raise SandboxError(f"The number of samples must be between 2 and {MAX_PLOT_SAMPLES}.")

        for expression in expressions:
            _check_length(expression)

        job = {
            "kind": "sample",
            "expressions": expressions,
            "x_min": x_min,
            "x_max": x_max,
            "samples": samples,
        }
        answer = await self._run(job, timeout_s)
        return [
            PlotSeriesData(label=expression.strip(), points=[(x, y) for x, y in points])
            for expression, points in zip(expressions, answer["curves"], strict=True)
        ]

    async def _run(self, job: dict[str, Any], timeout_s: float) -> dict[str, Any]:
        if self._pool is None:
            raise SandboxError("The compute engine is not running.")
        answer = await self._pool.run(job, min(timeout_s, MAX_TIMEOUT_S))
        if not answer["ok"]:
            raise SandboxError(answer["error"][:MAX_ERROR_LENGTH])
        return answer


def _check_length(expression: str) -> None:
    if len(expression) > MAX_EXPRESSION_LENGTH:
        raise SandboxError(f"The expression is longer than {MAX_EXPRESSION_LENGTH} characters.")
