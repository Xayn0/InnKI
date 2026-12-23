"""Tools backed by the math sandbox: exact computation, and plots of computed points."""

from collections.abc import Sequence
from typing import Protocol

from pydantic import BaseModel, Field

from app.agent.protocol import PlotProposal, PlotSeries, PlotSpec
from app.agent.tools.base import Tool, ToolContext, ToolInputError, ToolOutcome
from app.agent.tools.canvas import Done, PlacedInput, new_proposal_id, proposed
from app.sandbox import ComputeResult, PlotSeriesData, SandboxError


class MathEngine(Protocol):
    """The part of ``app.sandbox.Sandbox`` that the agent uses."""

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


# ------------------------------------------ Compute ----------------------------------------------


class ComputeInput(BaseModel):
    expression: str = Field(max_length=4_000, description="One expression, no statements.")
    purpose: str = Field(
        max_length=80,
        description="Completes 'Computed ...' in the user's progress log: 'the subsets of S'.",
    )


class Compute(Tool[ComputeInput]):
    # The LaTeX form saves the model work on formulas and matrices. Long ones are lists that it
    # lays out differently anyway, and would only fill its context twice.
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
            raise ToolInputError(f"The engine could not evaluate this: {result.error}")
        reply = result.text
        if result.latex and len(result.latex) <= self.MAX_LATEX_CHARS:
            reply += f"\nLaTeX: {result.latex}"
        return ToolOutcome(reply=reply, label=f"Computed {args.purpose}", detail=args.expression)


# -------------------------------------------- Plot -----------------------------------------------


class FunctionInput(BaseModel):
    expression: str = Field(description="In x, in the syntax of compute: 'x**2 - 3*x'.")
    label: str | None = Field(default=None, description="Legend text: 'f(x) = x² - 3x'.")


class PlotInput(PlacedInput):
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
        placement = args.resolve_placement(context)
        anchor = args.resolve(context.regions, allow_free_box=placement == "inside")
        try:
            sampled = await self._engine.sample_functions(
                [function.expression for function in args.functions], args.x_min, args.x_max
            )
        except SandboxError as error:
            raise ToolInputError(f"The engine could not sample this: {error}") from error

        series = [
            PlotSeries(label=function.label or data.label, points=data.points)
            for function, data in zip(args.functions, sampled, strict=True)
        ]
        proposal = PlotProposal(
            id=new_proposal_id(),
            plot=PlotSpec(
                x_label="x",
                x_range=(args.x_min, args.x_max),
                y_range=visible_y_range(series),
                series=series,
            ),
            title=args.title,
            anchor=anchor,
            placement=placement,
        )
        label = "Plotted " + ", ".join(line.label for line in series)
        return proposed(proposal, done=args.done, label=label)


def visible_y_range(series: Sequence[PlotSeries]) -> tuple[float, float] | None:
    """A range that crops spikes near asymptotes, or None when all points fit well together.

    Without it, one sample of 1/x next to 0 would flatten the rest of the curve into a line.
    """
    values = sorted(y for line in series for _, y in line.points if y is not None)
    if len(values) < 20:
        return None
    low, high = values[len(values) // 20], values[-len(values) // 20]
    spread = high - low
    if spread == 0 or values[-1] - values[0] < 8 * spread:
        return None
    return (low - spread / 4, high + spread / 4)
