from collections.abc import Sequence
from typing import Protocol

from pydantic import BaseModel, Field

from app.agent.protocol import PlotProposal, PlotSeries, PlotSpec
from app.agent.tools.base import Tool, ToolContext, ToolInputError, ToolOutcome
from app.agent.tools.canvas import (
    Done,
    PlacedInput,
    StyledInput,
    new_proposal_id,
    proposed,
    shown_title,
)
from app.sandbox import ComputeResult, PlotSeriesData, SandboxError


class MathEngine(Protocol):
    COMPUTE_REFERENCE: str

    async def run_compute(self, expression: str, *, timeout_s: float = 5.0) -> ComputeResult: ...

    async def sample_functions(
        self,
        expressions: list[str],
        x_min: float,
        x_max: float,
        *,
        samples: int = 200,
        timeout_s: float = 5.0,
    ) -> list[PlotSeriesData]: ...


class ComputeInput(BaseModel):
    expression: str = Field(max_length=4_000, description="One expression, no statements.")
    purpose: str = Field(
        max_length=80,
        description="Completes 'Computed ...' in the progress log: 'the subsets of S'.",
    )


class Compute(Tool[ComputeInput]):
    MAX_LATEX_CHARS = 400

    name = "compute"
    input_type = ComputeInput
    running_label = "Computing"
    uses_math_engine = True

    def __init__(self, engine: MathEngine) -> None:
        self._engine = engine
        self.description = f"Exact math. Only you see the result.\n{engine.COMPUTE_REFERENCE}"

    async def run(self, args: ComputeInput, context: ToolContext) -> ToolOutcome:
        result = await self._engine.run_compute(args.expression)
        if not result.ok:
            raise ToolInputError(
                f"The engine could not evaluate this: {result.error}", retryable=result.retryable
            )
        reply = result.text
        if result.latex and len(result.latex) <= self.MAX_LATEX_CHARS:
            reply += f"\nLaTeX: {result.latex}"
        return ToolOutcome(reply=reply, label=f"Computed {args.purpose}", detail=args.expression)


class FunctionInput(BaseModel):
    expression: str = Field(description="In x, in the syntax of compute: 'x**2 - 3*x'.")
    label: str | None = Field(default=None, description="Legend text: 'f(x) = x² - 3x'.")


class PlotInput(StyledInput, PlacedInput):
    functions: list[FunctionInput] = Field(min_length=1, max_length=6)
    x_min: float
    x_max: float = Field(description="Pick a range that shows the roots, extrema and asymptotes.")
    done: Done = False


class PlotFunction(Tool[PlotInput]):
    name = "plot_function"
    description = "Plot one or more functions of x on shared axes next to the user's work."
    input_type = PlotInput
    running_label = "Plotting"
    uses_math_engine = True

    def __init__(self, engine: MathEngine) -> None:
        self._engine = engine

    async def run(self, args: PlotInput, context: ToolContext) -> ToolOutcome:
        if args.x_min >= args.x_max:
            raise ToolInputError("`x_min` must be smaller than `x_max`.")
        try:
            sampled = await self._engine.sample_functions(
                [fn.expression for fn in args.functions], args.x_min, args.x_max
            )
        except SandboxError as error:
            raise ToolInputError(
                f"The engine could not sample this: {error}", retryable=error.retryable
            ) from error
        series = [
            PlotSeries(label=fn.label or data.label, points=data.points)
            for fn, data in zip(args.functions, sampled, strict=True)
        ]
        style = args.style_in(context)
        proposal = PlotProposal(
            id=new_proposal_id(),
            style=style,
            plot=PlotSpec(
                x_label="x",
                x_range=(args.x_min, args.x_max),
                y_range=visible_y_range(series),
                series=series,
            ),
            title=shown_title(args.title, style),
            anchor=args.resolve_anchor(context),
            placement=args.side,
            size=args.size,
        )
        return proposed(
            proposal, done=args.done, label="Plotted " + ", ".join(line.label for line in series)
        )


def visible_y_range(series: Sequence[PlotSeries]) -> tuple[float, float] | None:
    values = sorted(y for line in series for _, y in line.points if y is not None)
    if len(values) < 20:
        return None
    low, high = values[len(values) // 20], values[-len(values) // 20]
    spread = high - low
    if spread == 0 or values[-1] - values[0] < 8 * spread:
        return None
    return (low - spread / 4, high + spread / 4)
