"""Looks up tools by name (Registry), validates their input and runs them."""

import json
import re
from collections.abc import Collection, Iterable
from typing import Any

from pydantic import BaseModel, ValidationError

from app.agent.profiles import Profile
from app.agent.tools.base import Tool, ToolContext, ToolInputError, ToolOutcome, input_schema
from app.agent.tools.canvas import Annotate, DrawGraph, EditBlock, Erase, WriteOnCanvas
from app.agent.tools.document import CreateCanvas, MoveRegions, RedoResults, ReplaceRegions
from app.agent.tools.math import Compute, MathEngine, PlotFunction
from app.llm.types import ToolCall, ToolSpec


class ToolRegistry:
    def __init__(self, tools: Iterable[Tool], *, leave_out: Collection[str] = ()) -> None:
        """`leave_out`: optional fields that the model is not told about, for a short prompt."""
        self._tools = {tool.name: tool for tool in tools}
        self.specs = tuple(
            ToolSpec(
                tool.name, tool.description, _without(leave_out, input_schema(tool.input_type))
            )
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
        """Run a call as the model wrote it. Raises ToolInputError with a way to fix it."""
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
    """The tools of each profile. Ask mode answers in the chat, so it only gets `compute`."""
    compute = Compute(engine)
    basic: list[Tool] = [
        WriteOnCanvas(),
        DrawGraph(),
        PlotFunction(engine),
        Annotate(),
        EditBlock(),
        Erase(),
    ]
    # Every token counts there, and a new version can also be written anew.
    short = [tool for tool in basic if not isinstance(tool, EditBlock)]
    v2: list[Tool] = [*basic, compute, RedoResults(), ReplaceRegions(), CreateCanvas()]
    return {
        "agent": ToolRegistry([*v2, MoveRegions()]),
        "agent-v2": ToolRegistry(v2),
        "agent-basic": ToolRegistry([*basic, compute]),
        "agent-short": ToolRegistry(short, leave_out=("size", "width", "style", "title")),
        "ask": ToolRegistry([compute]),
        "chat": ToolRegistry([]),
    }


def _without(names: Collection[str], schema: dict[str, Any]) -> dict[str, Any]:
    required = schema.get("required", [])
    properties = {
        name: field
        for name, field in schema["properties"].items()
        if name in required or name not in names
    }
    return {**schema, "properties": properties}


# A backslash that starts no escape sequence of JSON, as in "\pi" or "\underline".
_LONE_BACKSLASH = re.compile(r'(\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})|\\')


def _read_arguments[InputT: BaseModel](input_type: type[InputT], source: str) -> InputT:
    """Models that write LaTeX sometimes forget that JSON needs every backslash twice."""
    try:
        return input_type.model_validate_json(source)
    except ValidationError as error:
        if error.errors()[0]["type"] != "json_invalid":
            raise
        repaired = _LONE_BACKSLASH.sub(lambda match: match[1] or r"\\", source)
        try:
            # Not strict, so that line breaks may stand in a text as they are.
            arguments = json.loads(repaired, strict=False)
        except ValueError:
            raise error from None
        return input_type.model_validate(arguments)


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
