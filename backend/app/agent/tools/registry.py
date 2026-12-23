"""Looks up tools by name (Registry), validates their input and runs them."""

from collections.abc import Iterable

from pydantic import ValidationError

from app.agent.profiles import Profile
from app.agent.tools.base import Tool, ToolContext, ToolInputError, ToolOutcome, input_schema
from app.agent.tools.canvas import Annotate, DrawGraph, EditBlock, Erase, WriteOnCanvas
from app.agent.tools.document import CreateCanvas, MoveRegions, RedoResults, ReplaceRegions
from app.agent.tools.math import Compute, MathEngine, PlotFunction
from app.llm.types import ToolCall, ToolSpec


class ToolRegistry:
    def __init__(self, tools: Iterable[Tool]) -> None:
        self._tools = {tool.name: tool for tool in tools}
        self.specs = tuple(
            ToolSpec(tool.name, tool.description, input_schema(tool.input_type))
            for tool in self._tools.values()
        )

    def running_label(self, name: str) -> str:
        tool = self._tools.get(name)
        return tool.running_label if tool else "Working"

    def uses_math_engine(self, name: str) -> bool:
        tool = self._tools.get(name)
        return tool is not None and tool.uses_math_engine

    async def execute(self, call: ToolCall, context: ToolContext) -> ToolOutcome:
        """Run a call as the model wrote it. Raises ToolInputError with a way to fix it."""
        tool = self._tools.get(call.name)
        if tool is None:
            raise ToolInputError(
                f"There is no tool '{call.name}'. Available: {', '.join(self._tools)}."
            )
        try:
            args = tool.input_type.model_validate_json(call.arguments_json)
        except ValidationError as error:
            raise ToolInputError(_explain(error)) from error
        return await tool.run(args, context)


def create_registries(engine: MathEngine) -> dict[Profile, ToolRegistry]:
    """The tools of each profile. Ask mode answers in the chat, so it only gets `compute`."""
    compute = Compute(engine)
    basic: list[Tool] = [
        WriteOnCanvas(),
        DrawGraph(),
        PlotFunction(engine),
        Annotate(),
        EditBlock(),
        Erase(),
        compute,
    ]
    v2: list[Tool] = [*basic, RedoResults(), ReplaceRegions(), CreateCanvas()]
    return {
        "agent": ToolRegistry([*v2, MoveRegions()]),
        "agent-v2": ToolRegistry(v2),
        "agent-basic": ToolRegistry(basic),
        "ask": ToolRegistry([compute]),
        "chat": ToolRegistry([]),
    }


MAX_LISTED_PROBLEMS = 20


def _explain(error: ValidationError) -> str:
    all_errors = error.errors(include_url=False, include_input=False)
    problems = [
        f"- {'.'.join(str(part) for part in problem['loc']) or 'input'}: {problem['msg']}"
        for problem in all_errors[:MAX_LISTED_PROBLEMS]
    ]
    if (remaining := len(all_errors) - MAX_LISTED_PROBLEMS) > 0:
        problems.append(f"... and {remaining} more of the same kind.")
    return "Invalid arguments. Fix these and call the tool again:\n" + "\n".join(problems)
