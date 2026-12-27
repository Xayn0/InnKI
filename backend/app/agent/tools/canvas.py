import re
import uuid
from typing import Annotated, Any, Literal, get_args

from pydantic import BaseModel, BeforeValidator, Field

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
    SketchCircleItem,
    SketchGridItem,
    SketchItem,
    SketchProposal,
    SketchSpec,
    SketchTextItem,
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
from app.agent.tools.markdown import clean_markdown, is_table_delimiter, split_table_cells

_ASCII_GRID_LINE = re.compile(r"^[|+\-_=:\s]*(?:[XxOo](?![A-Za-z0-9])[|+\-_=:\s]*)*$")
_EMPTY_CELL = re.compile(r"^(?:&nbsp;|\\ |\\quad|\s|_|·|•|☐|\u00a0)*$", re.IGNORECASE)
_GAME_CELL = re.compile(r"^[XxOo]$")
_GRID_REJECT_MESSAGE = (
    "Do not draw grids or boards with pipes/dashes in write_on_canvas. "
    'Call draw_sketch with items=[{"kind": "grid", "rows": 3, "cols": 3, "outer_border": false}] '
    "instead."
)


def new_proposal_id() -> str:
    return f"p-{uuid.uuid4().hex[:12]}"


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
    style: AnswerStyle | None = Field(
        default=None,
        description=(
            "Omit by default. Set only when asked for the other style ('typed' or 'handwriting')."
        ),
    )

    def style_in(self, context: ToolContext) -> AnswerStyle:
        return self.style or context.answer_style


def shown_title(title: str | None, style: AnswerStyle) -> str | None:
    return title if style == "typed" else None


Title = Annotated[str | None, BeforeValidator(lambda t: t[:120] if isinstance(t, str) else t)]


class SizedInput(BaseModel):
    size: Annotated[
        SizeHint | None,
        BeforeValidator(lambda v: v if v in get_args(SizeHint) else None),
    ] = Field(
        default=None,
        description=(
            "Omit by default (especially when keeping the current size). "
            "Set ONLY when explicitly asked to resize: 'fill' to fill a box or page, "
            "'larger' or 'smaller'."
        ),
    )


class PlacedInput(SizedInput):
    region: str | None = Field(
        default=None,
        description="Id of the region or section this belongs to, as listed, or 'new-section'.",
    )
    box: PixelRect | None = Field(
        default=None,
        description=(
            "Target part of `region` (or blank spot/grid cell when `region` is omitted), "
            "in pixels of its image."
        ),
    )
    side: Annotated[
        Placement,
        BeforeValidator(lambda v: v if v in get_args(Placement) else "auto"),
    ] = Field(
        default="auto",
        description=(
            "'inside' for a drawn box, grid cell, or blank space; "
            "otherwise 'right', 'below', 'left', 'above', or 'auto'."
        ),
    )
    title: Title = Field(default=None, description="Plain text, no LaTeX.")

    def resolve_anchor(self, context: ToolContext) -> Anchor:
        regions = context.regions
        raw_region = self.region.strip() if self.region is not None else ""
        if raw_region:
            if raw_region == NEW_SECTION:
                return Anchor(region_id=regions.find_section(NEW_SECTION))
            if section := regions.find_section(raw_region):
                return Anchor(region_id=section, rect=self.box)
            region = regions.find(raw_region)
            if region is None:
                raise ToolInputError(f"There is no region '{raw_region}'. {regions.describe_ids()}")
            if region.pending and regions.is_gone(region):
                region = regions.nearest(region.rect, region.image)
                if region is None:
                    if erased := regions.erased_user():
                        return Anchor(region_id=erased[0].id)
                    raise ToolInputError(
                        f"Region '{raw_region}' was already removed. {regions.describe_ids()}"
                    )
            if self.box is not None:
                if not regions.is_inside(self.box, region):
                    r = region.rect
                    raise ToolInputError(
                        f"`box` is not inside region '{region.id}', which spans x {r.x:.0f} to "
                        f"{r.x + r.width:.0f} and y {r.y:.0f} to {r.y + r.height:.0f} in pixels of "
                        f"image {region.image + 1}."
                    )
                return Anchor(region_id=region.id, rect=self.box)
            return Anchor(region_id=region.id)
        if self.box is not None:
            if self.side == "inside":
                return Anchor(rect=self.box)
            if (nearest := regions.nearest(self.box)) and regions.is_inside(self.box, nearest):
                return Anchor(region_id=nearest.id, rect=self.box)
            return Anchor(rect=self.box)
        if erased := regions.erased_user():
            return Anchor(region_id=erased[0].id)
        candidates = regions.candidates()
        if len(candidates) == 1:
            return Anchor(region_id=candidates[0].id)
        return Anchor()


class WriteInput(StyledInput, PlacedInput):
    markdown: str = Field(
        max_length=20_000,
        description="The result only. Markdown with tables and $...$ or $$...$$ LaTeX.",
    )
    width: Annotated[
        WidthHint, BeforeValidator(lambda v: v if v in get_args(WidthHint) else "medium")
    ] = "medium"
    done: Done = False


class WriteOnCanvas(Tool[WriteInput]):
    name = "write_on_canvas"
    description = (
        "Put a result on the canvas: a list, table, matrix, value or next lines of a derivation. "
        "Only for canvas results the user asked for; never for greetings, small talk, or chat."
    )
    input_type = WriteInput
    running_label = "Writing on the canvas"

    async def run(self, args: WriteInput, context: ToolContext) -> ToolOutcome:
        style = args.style_in(context)
        if _looks_like_ascii_grid_or_board(args.markdown, style):
            raise ToolInputError(_GRID_REJECT_MESSAGE)
        anchor = args.resolve_anchor(context)
        placement: Placement = (
            "inside"
            if anchor.region_id is None and anchor.rect is not None and args.side == "auto"
            else args.side
        )
        proposal = WriteProposal(
            id=new_proposal_id(),
            style=style,
            markdown=clean_markdown(args.markdown, style),
            title=shown_title(args.title, style),
            anchor=anchor,
            placement=placement,
            width=args.width,
            size=args.size,
        )
        return proposed(proposal, done=args.done, label="Wrote the result", detail=args.title)


class SketchInput(StyledInput, PlacedInput):
    width: float = Field(default=100, gt=0, le=2000)
    height: float = Field(default=100, gt=0, le=2000)
    items: list[SketchItem] = Field(
        min_length=1,
        max_length=80,
        description=(
            "Shapes in local 0..width x 0..height coordinates: "
            "grid (rows, cols, outer_border=false for tic-tac-toe, optional cells), "
            "line, arrow, rect, circle, polygon, text."
        ),
    )
    done: Done = False


_SKETCH_BOUNDS_MESSAGE = (
    "Sketch item coordinates must stay inside local (0..width, 0..height). "
    "To place an X, O, or mark inside an existing grid cell or spot on the canvas, "
    "call write_on_canvas with box (pixel coordinates from the ruler) and side='inside' "
    "instead of draw_sketch."
)


class DrawSketch(Tool[SketchInput]):
    name = "draw_sketch"
    description = (
        "Draw NEW grids, tic-tac-toe boards (kind='grid', outer_border=false, optional cells), "
        "lines, arrows, rectangles, circles, polygons, and text labels using local "
        "(0..width, 0..height) coordinates. For placing X, O, or marks inside an existing grid "
        "or spot, call write_on_canvas with box and side='inside' instead."
    )
    input_type = SketchInput
    running_label = "Drawing on the canvas"

    async def run(self, args: SketchInput, context: ToolContext) -> ToolOutcome:
        for item in args.items:
            if isinstance(item, SketchGridItem):
                if item.width is not None and item.width <= 0:
                    raise ToolInputError("Grid `width` must be positive.")
                if item.height is not None and item.height <= 0:
                    raise ToolInputError("Grid `height` must be positive.")
                for cell in item.cells:
                    if not (0 <= cell.row < item.rows and 0 <= cell.col < item.cols):
                        raise ToolInputError(
                            f"Grid cell ({cell.row}, {cell.col}) is outside "
                            f"{item.rows}x{item.cols} bounds."
                        )
            elif isinstance(item, SketchCircleItem):
                if not (0 <= item.cx <= args.width and 0 <= item.cy <= args.height):
                    raise ToolInputError(_SKETCH_BOUNDS_MESSAGE)
            elif isinstance(item, SketchTextItem):
                if not (0 <= item.x <= args.width and 0 <= item.y <= args.height):
                    raise ToolInputError(_SKETCH_BOUNDS_MESSAGE)
        style = args.style_in(context)
        anchor = args.resolve_anchor(context)
        placement: Placement = (
            "inside"
            if anchor.region_id is None and anchor.rect is not None and args.side == "auto"
            else args.side
        )
        proposal = SketchProposal(
            id=new_proposal_id(),
            style=style,
            sketch=SketchSpec(width=args.width, height=args.height, items=args.items),
            title=shown_title(args.title, style),
            anchor=anchor,
            placement=placement,
            size=args.size,
        )
        if len(args.items) == 1 and isinstance(args.items[0], SketchGridItem):
            grid = args.items[0]
            label = f"Drew a {grid.rows}x{grid.cols} grid"
        else:
            label = "Drew a sketch"
        return proposed(proposal, done=args.done, label=label, detail=args.title)


def _looks_like_ascii_grid_or_board(source: str, style: AnswerStyle) -> bool:
    text = source.replace("\r\n", "\n").strip()
    if not text:
        return False
    raw_lines = text.splitlines()
    if (
        len(raw_lines) >= 3
        and raw_lines[0].lstrip().startswith("```")
        and raw_lines[-1].strip() == "```"
    ):
        raw_lines = raw_lines[1:-1]
    if _has_board_table(raw_lines, style):
        return True
    blocks: list[list[str]] = []
    current: list[str] = []
    for line in raw_lines:
        if line.strip():
            current.append(line.strip())
        elif current:
            blocks.append(current)
            current = []
    if current:
        blocks.append(current)
    return any(_is_ascii_grid_block(block) for block in blocks)


def _is_ascii_grid_block(lines: list[str]) -> bool:
    if len(lines) < 2:
        return False
    if not all(_ASCII_GRID_LINE.match(line) for line in lines):
        return False
    has_pipe = any("|" in line for line in lines)
    has_bar = any(
        "--" in line
        or "+" in line
        or "_|" in line.replace(" ", "")
        or "|_" in line.replace(" ", "")
        or "-|" in line.replace(" ", "")
        or "|-" in line.replace(" ", "")
        for line in lines
    )
    return has_pipe and has_bar


def _has_board_table(lines: list[str], style: AnswerStyle) -> bool:
    i = 0
    while i + 1 < len(lines):
        header = lines[i]
        delim = lines[i + 1]
        if (
            header.strip()
            and "|" in header
            and is_table_delimiter(delim)
            and len(split_table_cells(header)) == len(split_table_cells(delim))
        ):
            data_rows = [split_table_cells(header)]
            cols = len(data_rows[0])
            i += 2
            while i < len(lines) and lines[i].strip() and "|" in lines[i]:
                data_rows.append(split_table_cells(lines[i]))
                i += 1
            if 2 <= len(data_rows) <= 5 and 2 <= cols <= 5:
                cells = [cell for row in data_rows for cell in row]
                if all(_is_blank_or_game_cell(cell, style) for cell in cells):
                    return True
            continue
        i += 1
    return False


def _is_blank_or_game_cell(cell: str, style: AnswerStyle) -> bool:
    if _EMPTY_CELL.match(cell):
        return True
    return style == "handwriting" and bool(_GAME_CELL.match(cell))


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
        "Draw nodes and edges (graph, tree, automaton). "
        "Use write_on_canvas for adjacency lists or matrices."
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
        style = args.style_in(context)
        proposal = GraphProposal(
            id=new_proposal_id(),
            style=style,
            graph=GraphSpec(
                directed=args.directed,
                nodes=[GraphNode(id=n.id, label=n.label or n.id) for n in args.nodes],
                edges=[GraphEdge(from_=e.from_, to=e.to, label=e.label) for e in args.edges],
                layout=args.layout,
            ),
            title=shown_title(args.title, style),
            anchor=args.resolve_anchor(context),
            placement=args.side,
            size=args.size,
        )
        return proposed(proposal, done=args.done, label="Drew a graph", detail=args.title)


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
        description=(
            "'circle' or 'cross' for a mistake, 'check' for correct, others to point something out."
        )
    )
    note: str | None = Field(
        default=None,
        max_length=200,
        description="Short note next to the mark, e.g. 'Sign: (-3)(-2) = +6'.",
    )
    done: Done = False


class Annotate(Tool[AnnotateInput]):
    name = "annotate"
    description = (
        "Mark user writing with a short note (circle a mistake, tick a right step). "
        "Pass `box` when targeting one line."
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
        return proposed(
            proposal, done=args.done, label=ANNOTATION_LABELS[args.style], detail=args.note
        )


class EditInput(BaseModel):
    region: str = Field(description="Id of a region of kind 'block'.")
    title: Title = Field(default=None, description="New title, plain text. Omit to keep current.")
    markdown: str = Field(max_length=20_000, description="The complete new content.")
    done: Done = False


class EditBlock(Tool[EditInput]):
    name = "edit_block"
    description = "Replace the content of an existing block instead of adding a second version."
    input_type = EditInput
    running_label = "Updating a block"

    async def run(self, args: EditInput, context: ToolContext) -> ToolOutcome:
        region = require_region(context.regions, args.region)
        if region.pending:
            raise ToolInputError(
                f"'{region.id}' is PENDING. Use redo_results or erase and write it anew."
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
    regions: list[str] = Field(
        min_length=1,
        max_length=MAX_REGIONS,
        description=(
            "Ids to remove. Never pass a `frame-` id when asked to delete content inside the box."
        ),
    )
    done: Done = False


class Erase(Tool[EraseInput]):
    name = "erase"
    description = (
        "Remove regions the user wants gone, or PENDING results being replaced. "
        "Never pass a `frame-` id unless explicitly asked to delete the box itself."
    )
    input_type = EraseInput
    running_label = "Choosing what to erase"

    async def run(self, args: EraseInput, context: ToolContext) -> ToolOutcome:
        found: dict[str, Any] = {}
        for id_ in args.regions:
            section_items = context.regions.section_regions(id_)
            if section_items is not None:
                erasable = [
                    region
                    for region in section_items
                    if not region.pending
                    and not region.id.startswith("frame-")
                    and region.kind not in ("pdf-page", "image")
                    and not (region.content or "").startswith("A line that divides")
                ]
                if not erasable:
                    raise ToolInputError(f"Section '{id_}' has no erasable content.")
                for region in erasable:
                    found[region.id] = region
            else:
                region = require_region(context.regions, id_)
                found[region.id] = region
        if gone := [id_ for id_, region in found.items() if context.regions.is_gone(region)]:
            raise ToolInputError(f"You already erased or replaced {', '.join(gone)}. Leave it out.")
        context.regions.mark_erased(found.values())
        proposal = EraseProposal(id=new_proposal_id(), region_ids=list(found))
        count = len(found)
        noun = "1 item" if count == 1 else f"{count} items"
        if all(region.pending for region in found.values()):
            label = "Took back 1 result" if count == 1 else f"Took back {count} results"
        else:
            label = f"Suggested erasing {noun}"
        return proposed(proposal, done=args.done, label=label)
