"""Tools that propose changes to the canvas. The user accepts or rejects each one."""

import uuid
from typing import Annotated, Any, Literal, get_args

from pydantic import (
    BaseModel,
    BeforeValidator,
    Field,
    ValidationError,
    ValidatorFunctionWrapHandler,
    WrapValidator,
)

from app.agent.profiles import MOVE_AND_INSIDE_VERSION, SIZE_VERSION
from app.agent.protocol import (
    MAX_REGIONS,
    NEW_SECTION,
    Anchor,
    AnnotateProposal,
    AnnotationStyle,
    AnswerStyle,
    CanvasProposal,
    EditProposal,
    EraseProposal,
    GraphEdge,
    GraphNode,
    GraphProposal,
    GraphSpec,
    PixelRect,
    Placement,
    SizeHint,
    WidthHint,
    WriteProposal,
)
from app.agent.tools.base import (
    RegionTarget,
    Tool,
    ToolContext,
    ToolInputError,
    ToolOutcome,
    require_region,
)
from app.agent.tools.markdown import clean_markdown


def new_proposal_id() -> str:
    return f"p-{uuid.uuid4().hex[:12]}"


# Every input that proposes something ends with this field. Last, because models fill in fields in
# order and can only judge this one after writing the others.
Done = Annotated[
    bool, Field(description="True if nothing is left to do for the request after this.")
]


def proposed(
    proposal: CanvasProposal,
    *,
    done: bool,
    label: str,
    detail: str | None = None,
    remark: str | None = None,
) -> ToolOutcome:
    return ToolOutcome(
        reply="Proposed. The user sees it now, so do not make it again or describe it.",
        label=label,
        detail=detail,
        proposal=proposal,
        remark=remark,
        completes_request=done,
    )


class StyledInput(BaseModel):
    """Mixin for tools whose result can be written by hand."""

    style: AnswerStyle | None = Field(
        default=None,
        description="Omit this field by default. Set it only when the user explicitly asks for the "
        "other style (e.g. 'typed'/'printed' or 'by hand'/'handwritten').",
    )

    def style_in(self, context: ToolContext) -> AnswerStyle:
        return self.style or context.answer_style


def shown_title(title: str | None, style: AnswerStyle) -> str | None:
    """On paper, nobody writes a caption over every result. Its first line says what it is."""
    return title if style == "typed" else None


def _cut_title(title: Any) -> Any:
    return title[:120] if isinstance(title, str) else title


Title = Annotated[str | None, BeforeValidator(_cut_title)]


def _known_side(side: Any) -> Any:
    """Something like "bottom right" leaves the choice to the app."""
    return side if side in get_args(Placement) else "auto"


def _known_width(width: Any) -> Any:
    return width if width in get_args(WidthHint) else "medium"


def _known_size(size: Any) -> Any:
    return size if size in get_args(SizeHint) else None


def _drop_invalid(value: Any, validate: ValidatorFunctionWrapHandler) -> Any:
    try:
        return validate(value)
    except ValidationError:
        return None


class SizedInput(BaseModel):
    """Optional size preference relative to what is on the canvas now."""

    size: Annotated[SizeHint | None, BeforeValidator(_known_size)] = Field(
        default=None,
        description="Only when asked: 'fill' the box or free room, 'larger' or 'smaller'.",
    )

    def resolve_size(self, context: ToolContext) -> SizeHint | None:
        return self.size if context.protocol_version >= SIZE_VERSION else None


class PlacedInput(SizedInput):
    """Input shared by every tool that adds something new.

    A result in a place that is a little off is worth more than an error, after which the model
    writes all of it again while the user waits. So whatever is wrong with the place is repaired.
    """

    region: str | None = Field(
        default=None,
        description="Id of the region or section this belongs to, as listed, or 'new-section'.",
    )
    box: Annotated[PixelRect | None, WrapValidator(_drop_invalid)] = Field(
        default=None,
        description="Only if a part of that region is meant, such as one line: where this part is, "
        "in pixels of its image. Not where the result goes.",
    )
    side: Annotated[Placement, BeforeValidator(_known_side)] = Field(
        default="auto",
        description="Where to put it relative to the region: 'inside' for a drawn box, circle or "
        "blank space; otherwise 'right', 'below', 'left', 'above' or 'auto'.",
    )
    title: Title = Field(default=None, description="Plain text, no LaTeX.")

    def resolve_anchor(self, context: ToolContext) -> Anchor:
        regions = context.regions
        if section := regions.find_section(self.region or ""):
            return Anchor(region_id=section)
        region = regions.find(self.region or "")
        if region and regions.is_gone(region):
            # Most likely a result of its own that the model has just taken back.
            region = regions.nearest(region.rect, region.image)
        if region is None and self.box:
            if self.resolve_placement(context) == "inside":
                return Anchor(rect=self.box)
            region = regions.nearest(self.box)
        candidates = regions.candidates()
        if region is None and len(candidates) == 1:
            [region] = candidates
        if region is None:
            is_selected = any(candidate.selected for candidate in candidates)
            # Without either, the app puts it next to what is selected or in view.
            return Anchor(region_id=None if is_selected else regions.find_section(NEW_SECTION))
        is_part = self.box is not None and regions.is_inside(self.box, region)
        return Anchor(region_id=region.id, rect=self.box if is_part else None)

    def resolve_placement(self, context: ToolContext) -> Placement:
        if self.side == "inside" and context.protocol_version < MOVE_AND_INSIDE_VERSION:
            return "auto"
        return self.side


# ------------------------------------------- Write -----------------------------------------------


class WriteInput(StyledInput, PlacedInput):
    markdown: str = Field(
        max_length=20_000,
        description="The result only. Markdown with tables and $...$ or $$...$$ LaTeX.",
    )
    width: Annotated[WidthHint, BeforeValidator(_known_width)] = "medium"
    done: Done = False


class WriteOnCanvas(Tool[WriteInput]):
    name = "write_on_canvas"
    description = (
        "Put a result next to the user's work: a list, table, matrix, value or the next lines of "
        "a derivation. One call per distinct result. Only for a canvas result the user asked for; "
        "never for greetings, small talk, or conversational replies."
    )
    input_type = WriteInput
    running_label = "Writing on the canvas"

    async def run(self, args: WriteInput, context: ToolContext) -> ToolOutcome:
        style = args.style_in(context)
        placement = args.resolve_placement(context)
        proposal = WriteProposal(
            id=new_proposal_id(),
            style=style,
            markdown=clean_markdown(args.markdown, style),
            title=shown_title(args.title, style),
            anchor=args.resolve_anchor(context),
            placement=placement,
            width=args.width,
            size=args.resolve_size(context),
        )
        return proposed(proposal, done=args.done, label="Wrote the result", detail=args.title)


# ------------------------------------------- Graph -----------------------------------------------


class NodeInput(BaseModel):
    id: str
    label: str | None = Field(default=None, description="Shown instead of the id.")


class EdgeInput(BaseModel):
    from_: str = Field(alias="from")
    to: str
    label: str | None = Field(default=None, description="E.g. a weight.")


class GraphInput(StyledInput, PlacedInput):
    nodes: list[NodeInput] = Field(min_length=1, max_length=200)
    edges: list[EdgeInput] = Field(max_length=2_000)
    directed: bool
    layout: Literal["circle", "layered", "grid", "force"] = Field(
        default="circle",
        description="'layered' for trees and DAGs, 'force' for more than 12 nodes.",
    )
    done: Done = False


class DrawGraph(Tool[GraphInput]):
    name = "draw_graph"
    description = (
        "Draw a picture of nodes and edges: a graph, tree or automaton. An adjacency list or "
        "matrix is text, so it goes through write_on_canvas."
    )
    input_type = GraphInput
    running_label = "Drawing a graph"

    async def run(self, args: GraphInput, context: ToolContext) -> ToolOutcome:
        ids = [node.id for node in args.nodes]
        if len(set(ids)) < len(ids):
            raise ToolInputError("Node ids must be unique. Use `label` for repeated names.")
        unknown = {end for edge in args.edges for end in (edge.from_, edge.to)} - set(ids)
        if unknown:
            raise ToolInputError(f"These edge ends are not in `nodes`: {sorted(unknown)}.")

        graph = GraphSpec(
            directed=args.directed,
            nodes=[GraphNode(id=node.id, label=node.label or node.id) for node in args.nodes],
            edges=[GraphEdge(from_=e.from_, to=e.to, label=e.label) for e in args.edges],
            layout=args.layout,
        )
        style = args.style_in(context)
        placement = args.resolve_placement(context)
        proposal = GraphProposal(
            id=new_proposal_id(),
            style=style,
            graph=graph,
            title=shown_title(args.title, style),
            anchor=args.resolve_anchor(context),
            placement=placement,
            size=args.resolve_size(context),
        )
        return proposed(proposal, done=args.done, label="Drew a graph", detail=args.title)


# ------------------------------------------ Annotate ---------------------------------------------

ANNOTATION_LABELS: dict[AnnotationStyle, str] = {
    "circle": "Circled a spot",
    "underline": "Underlined a spot",
    "arrow": "Pointed at a spot",
    "highlight": "Highlighted a spot",
    "check": "Ticked a step",
    "cross": "Crossed a step",
}


class AnnotateInput(RegionTarget):
    style: AnnotationStyle = Field(
        description="'circle' or 'cross' for a mistake, 'check' for something correct, the "
        "others to point something out."
    )
    note: str | None = Field(
        default=None,
        max_length=200,
        description="Shown next to the mark, e.g. 'Sign: (-3)(-2) = +6'.",
    )
    done: Done = False


class Annotate(Tool[AnnotateInput]):
    name = "annotate"
    description = (
        "Mark something the user wrote, with a short note: circle a wrong step, tick a right "
        "one. When the region holds more than the line you mean, give its `box`."
    )
    input_type = AnnotateInput
    running_label = "Marking up your work"

    async def run(self, args: AnnotateInput, context: ToolContext) -> ToolOutcome:
        proposal = AnnotateProposal(
            id=new_proposal_id(),
            target=args.resolve(context.regions),
            style=args.style,
            note=args.note,
        )
        label = ANNOTATION_LABELS[args.style]
        return proposed(proposal, done=args.done, label=label, detail=args.note)


# --------------------------------------- Edit and erase ------------------------------------------


class EditInput(BaseModel):
    region: str = Field(description="Id of a region of kind 'block'.")
    title: Title = Field(
        default=None, description="New title, plain text. Omit it if the old one still fits."
    )
    markdown: str = Field(max_length=20_000, description="The complete new content.")
    done: Done = False


class EditBlock(Tool[EditInput]):
    name = "edit_block"
    description = (
        "Replace the content of a block on the canvas, to correct or extend an earlier result "
        "instead of adding a second version."
    )
    input_type = EditInput
    running_label = "Updating a block"

    async def run(self, args: EditInput, context: ToolContext) -> ToolOutcome:
        region = require_region(context.regions, args.region)
        if region.pending:
            raise ToolInputError(
                f"'{region.id}' is PENDING. Take it back and put the new version in its place."
            )
        if region.kind != "block":
            raise ToolInputError(
                f"'{region.id}' is {region.kind}, not a block. Use write_on_canvas to add text."
            )
        proposal = EditProposal(
            id=new_proposal_id(),
            block_id=region.id,
            markdown=clean_markdown(args.markdown),
            title=args.title,
        )
        return proposed(proposal, done=args.done, label="Updated a block", detail=args.title)


class EraseInput(BaseModel):
    regions: list[str] = Field(min_length=1, max_length=MAX_REGIONS, description="Region ids.")
    done: Done = False


class Erase(Tool[EraseInput]):
    name = "erase"
    description = (
        "Remove regions: what the user wants gone, and PENDING results of yours that you make anew."
    )
    input_type = EraseInput
    running_label = "Choosing what to erase"

    async def run(self, args: EraseInput, context: ToolContext) -> ToolOutcome:
        found = {id_: require_region(context.regions, id_) for id_ in args.regions}
        context.regions.mark_gone(found.values())
        proposal = EraseProposal(id=new_proposal_id(), region_ids=list(found))
        if all(region.pending for region in found.values()):
            label = "Took back 1 result" if len(found) == 1 else f"Took back {len(found)} results"
        else:
            label = f"Suggested erasing {'1 item' if len(found) == 1 else f'{len(found)} items'}"
        return proposed(proposal, done=args.done, label=label)
