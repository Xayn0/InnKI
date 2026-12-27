import json
import re
from collections.abc import Iterable

from pydantic import BaseModel, ValidationError

from app.agent.profiles import Profile
from app.agent.tools.base import Tool, ToolContext, ToolInputError, ToolOutcome, input_schema
from app.agent.tools.canvas import Annotate, DrawGraph, DrawSketch, EditBlock, Erase, WriteOnCanvas
from app.agent.tools.document import CreateCanvas, MoveRegions, RedoResults, ReplaceRegions
from app.agent.tools.math import Compute, MathEngine, PlotFunction
from app.llm.types import ToolCall, ToolSpec

_LONE_BACKSLASH = re.compile(r'(\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})|\\')
MAX_LISTED_PROBLEMS = 20


class ToolRegistry:
    def __init__(self, tools: Iterable[Tool]) -> None:
        self._tools = {tool.name: tool for tool in tools}
        self.specs = tuple(
            ToolSpec(tool.name, tool.description, input_schema(tool.input_type))
            for tool in self._tools.values()
        )

    def extended_by(self, tool: Tool) -> "ToolRegistry":
        return ToolRegistry([*self._tools.values(), tool])

    def running_label(self, name: str) -> str:
        tool = self._tools.get(name)
        return tool.running_label if tool else "Working"

    def uses_math_engine(self, name: str) -> bool:
        tool = self._tools.get(name)
        return tool is not None and tool.uses_math_engine

    async def execute(self, call: ToolCall, context: ToolContext) -> ToolOutcome:
        tool = self._tools.get(call.name)
        if tool is None:
            raise ToolInputError(
                f"There is no tool '{call.name}'. Available: {', '.join(self._tools)}."
            )
        try:
            args = _read_arguments(tool.input_type, call.arguments_json)
        except ValidationError as error:
            raise ToolInputError(_explain(error)) from error
        return await tool.run(args, context)


def create_registries(engine: MathEngine) -> dict[Profile, ToolRegistry]:
    compute = Compute(engine)
    return {
        "agent": ToolRegistry(
            [
                WriteOnCanvas(),
                DrawGraph(),
                DrawSketch(),
                PlotFunction(engine),
                Annotate(),
                EditBlock(),
                Erase(),
                compute,
                RedoResults(),
                ReplaceRegions(),
                CreateCanvas(),
                MoveRegions(),
            ]
        ),
        "ask": ToolRegistry([compute]),
        "chat": ToolRegistry([]),
    }


def _read_arguments[InputT: BaseModel](input_type: type[InputT], source: str) -> InputT:
    try:
        return input_type.model_validate_json(source)
    except ValidationError as error:
        if error.errors()[0]["type"] != "json_invalid":
            raise
        repaired = _LONE_BACKSLASH.sub(lambda match: match[1] or r"\\", source)
        try:
            arguments = json.loads(repaired, strict=False)
        except ValueError:
            raise error from None
        return input_type.model_validate(arguments)


def _explain(error: ValidationError) -> str:
    all_errors = error.errors(include_url=False, include_input=False)
    problems = [
        f"- {'.'.join(str(part) for part in problem['loc']) or 'input'}: {problem['msg']}"
        for problem in all_errors[:MAX_LISTED_PROBLEMS]
    ]
    if (remaining := len(all_errors) - MAX_LISTED_PROBLEMS) > 0:
        problems.append(f"... and {remaining} more of the same kind.")
    return "Invalid arguments. Fix these and call the tool again:\n" + "\n".join(problems)
