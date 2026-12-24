"""What a tool is: a name, typed input, and an effect (Strategy).

Tools never touch the canvas. They return a ToolOutcome that may carry a proposal, which the
runner streams to the client.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any, ClassVar

from pydantic import BaseModel, Field

from app.agent.protocol import (
    PROTOCOL_VERSION,
    Anchor,
    AnswerStyle,
    CanvasProposal,
    ContextRegion,
    PixelRect,
)
from app.agent.regions import RegionIndex


class ToolInputError(Exception):
    """The model called a tool wrongly. The message goes back to it, so it says how to fix it."""


@dataclass(frozen=True)
class ToolContext:
    """What tools know about the request."""

    regions: RegionIndex
    # How results look unless the model chooses the other style.
    answer_style: AnswerStyle
    protocol_version: int = PROTOCOL_VERSION
    # Ids of the other notes that the model may ask for.
    library: tuple[str, ...] = ()


@dataclass(frozen=True)
class ToolOutcome:
    # What the model reads next.
    reply: str
    # What the user reads in the activity log.
    label: str
    detail: str | None = None
    proposal: CanvasProposal | None = None
    # What the user should know about it. Goes to the chat.
    remark: str | None = None
    # The model declared the request complete, so the run can end without asking it again.
    completes_request: bool = False
    # Notes that the model has to read before it can go on, which ends the run.
    requested_notes: tuple[str, ...] = ()


class Tool[InputT: BaseModel](ABC):
    name: ClassVar[str]
    description: str
    input_type: type[InputT]
    # Activity label shown while the model is still writing the call.
    running_label: ClassVar[str]
    # Whether calls occupy a worker of the math engine, which all users share.
    uses_math_engine: ClassVar[bool] = False

    @abstractmethod
    async def run(self, args: InputT, context: ToolContext) -> ToolOutcome:
        """Raise ToolInputError when the arguments make no sense on this canvas."""


class RegionTarget(BaseModel):
    """Mixin for tools that refer to a place on the canvas."""

    region: str | None = Field(
        default=None,
        description="Id of the region this belongs to, as listed. Omit if image 1 has none.",
    )
    box: PixelRect | None = Field(
        default=None,
        description="The part of it that is meant, such as one line or one exercise, in pixels of "
        "its image. Omit for the whole region.",
    )

    def resolve(self, regions: RegionIndex, *, allow_free_box: bool = False) -> Anchor:
        if self.region:
            region = require_region(regions, self.region)
        elif allow_free_box and self.box is not None:
            return Anchor(rect=self.box)
        elif self.box and (nearest := regions.nearest(self.box)):
            region = nearest
        else:
            candidates = regions.candidates()
            if not candidates:
                return Anchor(rect=self.box)
            if len(candidates) > 1:
                raise ToolInputError(f"`region` is missing. {regions.describe_ids()}")
            [region] = candidates
        if regions.is_gone(region):
            raise ToolInputError(
                f"You erased or replaced '{region.id}'. Name the user's own work instead."
            )
        if self.box and not regions.is_inside(self.box, region):
            r = region.rect
            raise ToolInputError(
                f"`box` is not inside region '{region.id}', which spans x {r.x:.0f} to "
                f"{r.x + r.width:.0f} and y {r.y:.0f} to {r.y + r.height:.0f} in pixels of "
                f"image {region.image + 1}."
            )
        return Anchor(region_id=region.id, rect=self.box)


def require_region(regions: RegionIndex, region_id: str) -> ContextRegion:
    region = regions.find(region_id)
    if region is None:
        raise ToolInputError(f"There is no region '{region_id}'. {regions.describe_ids()}")
    return region


# Checked on our side only. Groq enforces `maxLength` with a pattern that cannot match a line
# break, which silently squeezed every table and list into one line.
_UNSENT_LIMITS = {
    "maxLength",
    "minLength",
    "maxItems",
    "minItems",
    "minimum",
    "additionalProperties",
}


def input_schema(model: type[BaseModel]) -> dict[str, Any]:
    """The model's JSON Schema in its simplest form.

    Pydantic spells out references, generated titles and `null` alternatives. Small models fill in
    plain schemas far more reliably, and optional fields may simply be left out.
    """
    schema = model.model_json_schema()
    definitions = schema.pop("$defs", {})

    def simplify(node: Any) -> Any:
        if isinstance(node, list):
            return [simplify(item) for item in node]
        if not isinstance(node, dict):
            return node
        node = dict(node)
        if "$ref" in node:
            node = {**definitions[node.pop("$ref").rsplit("/", 1)[-1]], **node}
        if "anyOf" in node:
            [only_type] = [option for option in node.pop("anyOf") if option != {"type": "null"}]
            return simplify({**only_type, **node})
        # A generated title is a string. A property that is *named* title is a schema.
        if isinstance(node.get("title"), str):
            del node["title"]
        if node.get("default", ...) is None:
            del node["default"]
        return {key: simplify(value) for key, value in node.items() if key not in _UNSENT_LIMITS}

    return simplify(schema)
