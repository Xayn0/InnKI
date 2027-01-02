from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any, ClassVar

from pydantic import BaseModel, Field

from app.agent.protocol import Anchor, AnswerStyle, CanvasProposal, ContextRegion, PixelRect
from app.agent.regions import RegionIndex


class ToolInputError(Exception):
    def __init__(self, message: str, *, retryable: bool = False) -> None:
        super().__init__(message)
        self.retryable = retryable


@dataclass(frozen=True)
class ToolContext:
    regions: RegionIndex
    answer_style: AnswerStyle
    library: tuple[str, ...] = ()


@dataclass(frozen=True)
class ToolOutcome:
    reply: str
    label: str
    detail: str | None = None
    proposal: CanvasProposal | None = None
    remark: str | None = None
    completes_request: bool = False
    requested_notes: tuple[str, ...] = ()


class Tool[InputT: BaseModel](ABC):
    name: ClassVar[str]
    description: str
    input_type: type[InputT]
    running_label: ClassVar[str]
    uses_math_engine: ClassVar[bool] = False

    @abstractmethod
    async def run(self, args: InputT, context: ToolContext) -> ToolOutcome:
        pass


class RegionTarget(BaseModel):
    region: str | None = Field(default=None, description="Target region id.")
    box: PixelRect | None = Field(default=None, description="Sub-box in image pixels.")

    def resolve(
        self,
        regions: RegionIndex,
        *,
        allow_free_box: bool = False,
        allow_erased_user: bool = False,
    ) -> Anchor:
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
        if regions.is_gone(region) and not (
            allow_erased_user and not region.pending and region in regions.erased_user()
        ):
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


_UNSENT_LIMITS = {
    "maxLength",
    "minLength",
    "maxItems",
    "minItems",
    "minimum",
    "maximum",
    "exclusiveMinimum",
    "exclusiveMaximum",
    "additionalProperties",
    "discriminator",
}


def input_schema(model: type[BaseModel]) -> dict[str, Any]:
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
            options = [option for option in node.pop("anyOf") if option != {"type": "null"}]
            if len(options) == 1:
                return simplify({**options[0], **node})
            node["anyOf"] = options
        if isinstance(node.get("title"), str):
            del node["title"]
        if node.get("default", ...) is None:
            del node["default"]
        return {key: simplify(value) for key, value in node.items() if key not in _UNSENT_LIMITS}

    return simplify(schema)
