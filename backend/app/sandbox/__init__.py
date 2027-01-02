import asyncio
import math
from dataclasses import dataclass
from typing import Any

from . import reference
from .lockdown import hide_process_from_workers
from .pool import WorkerPool
from .values import (
    MAX_ERROR_LENGTH,
    MAX_EXPRESSION_LENGTH,
    MAX_PLOT_EXPRESSIONS,
    MAX_PLOT_SAMPLES,
    MAX_TIMEOUT_S,
    SandboxError,
)

__all__ = [
    "ComputeResult",
    "PlotSeriesData",
    "Sandbox",
    "SandboxError",
]


@dataclass(frozen=True)
class ComputeResult:
    ok: bool
    text: str
    latex: str | None
    error: str | None
    retryable: bool = False


@dataclass(frozen=True)
class PlotSeriesData:
    label: str
    points: list[tuple[float, float | None]]


class Sandbox:
    COMPUTE_REFERENCE = reference.COMPUTE_REFERENCE

    def __init__(self) -> None:
        self._pool: WorkerPool | None = None

    async def start(self) -> None:
        hide_process_from_workers()
        self._pool = WorkerPool()
        await asyncio.to_thread(self._pool.wait_until_ready)

    async def aclose(self) -> None:
        if self._pool is not None:
            await asyncio.to_thread(self._pool.close)

    async def run_compute(self, expression: str, *, timeout_s: float = 5.0) -> ComputeResult:
        try:
            _check_length(expression)
            job = {"kind": "compute", "expression": expression}
            answer = await self._run(job, timeout_s)
        except SandboxError as error:
            return ComputeResult(
                ok=False, text="", latex=None, error=str(error), retryable=error.retryable
            )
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
            raise SandboxError("The compute engine is not running.", retryable=True)
        answer = await self._pool.run(job, min(timeout_s, MAX_TIMEOUT_S))
        if not answer["ok"]:
            raise SandboxError(answer["error"][:MAX_ERROR_LENGTH])
        return answer


def _check_length(expression: str) -> None:
    if len(expression) > MAX_EXPRESSION_LENGTH:
        raise SandboxError(f"The expression is longer than {MAX_EXPRESSION_LENGTH} characters.")
