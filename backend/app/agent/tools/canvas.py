import re
import uuid
from typing import Annotated, Any, Literal, get_args

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field

from app.agent.protocol import (
    MAX_REGIONS,
    NEW_SECTION,
    Anchor,
    AnnotateProposal,
    AnnotationStyle,
    AnswerStyle,
    CanvasProposal,
    EraseProposal,
    GraphEdge,
    GraphNode,
    GraphProposal,
    GraphSpec,
    PixelRect,
    Placement,
    SizeHint,
    SketchArcItem,
    SketchArrowItem,
    SketchCircleItem,
    SketchCoordinateSpace,
    SketchGridCell,
    SketchGridItem,
    SketchItem,
    SketchLineItem,
    SketchPolygonItem,
    SketchProposal,
    SketchRectItem,
    SketchSpec,
    SketchTextAlign,
    SketchTextItem,
    SketchTool,
    WidthHint,
    WriteProposal,
)
from app.agent.regions import RegionIndex, is_frame_region, is_structural_region
from app.agent.tools.base import (
    RegionTarget,
    Tool,
    ToolContext,
    ToolInputError,
    ToolOutcome,
    require_region,
)
from app.agent.tools.markdown import clean_markdown

_ASCII_GRID_LINE = re.compile(r"^[|+\-_=:\s]*(?:[XxOo](?![A-Za-z0-9])[|+\-_=:\s]*)*$")
_GRID_REJECT_MESSAGE = (
    "Do not draw grids or boards with pipes/dashes in write_on_canvas. "
    'Call draw_sketch with a "grid" item instead.'
)
_LOCAL_BOUNDS_MESSAGE = (
    "Sketch item coordinates must stay inside local (0..width, 0..height). "
    "For drawing directly onto Image N pixels, set space='image' (and image=N); "
    "for text inside an existing cell, call write_on_canvas with box and side='inside'."
)


def new_proposal_id() -> str:
    return f"p-{uuid.uuid4().hex[:12]}"


Done = Annotated[bool, Field(description="True if this completes the request.")]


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
        description="Omit by default; set only to override ('typed' or 'handwriting').",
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
        description="Omit unless asked to resize ('fill', 'larger', 'smaller').",
    )


class PlacedInput(SizedInput):
    region: str | None = Field(
        default=None,
        description="Region id, section id, or 'new-section'.",
    )
    box: PixelRect | None = Field(
        default=None,
        description="Target sub-box or free area in image pixels.",
    )
    side: Annotated[
        Placement,
        BeforeValidator(lambda v: v if v in get_args(Placement) else "auto"),
    ] = Field(
        default="auto",
        description="'inside', 'right', 'below', 'left', 'above', or 'auto'.",
    )
    title: Title = Field(default=None, description="Plain text title, no LaTeX.")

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
        description="Result only: Markdown with $...$ or $$...$$ LaTeX.",
    )
    width: Annotated[
        WidthHint, BeforeValidator(lambda v: v if v in get_args(WidthHint) else "medium")
    ] = "medium"
    done: Done = False


class WriteOnCanvas(Tool[WriteInput]):
    name = "write_on_canvas"
    description = (
        "Put a result on the canvas (list, table, matrix, value, derivation). Never for "
        "greetings, chat, explanations ('explain'/'why'/'what is'; answer those in chat with "
        "no canvas tool), or ASCII grids."
    )
    input_type = WriteInput
    running_label = "Writing on the canvas"

    async def run(self, args: WriteInput, context: ToolContext) -> ToolOutcome:
        style = args.style_in(context)
        if _looks_like_ascii_grid(args.markdown):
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


class GridCellInput(BaseModel):
    model_config = ConfigDict(extra="ignore")

    row: int = Field(description="0-indexed row (0=top).")
    col: int = Field(description="0-indexed column (0=left).")
    text: str
    color: str | None = Field(
        default=None,
        description="Stroke color ('red', 'blue', 'green', 'orange', or #hex).",
    )


class FlatSketchItem(BaseModel):
    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    kind: Literal["grid", "line", "arrow", "rect", "circle", "arc", "polygon", "text"]
    rows: int | None = None
    cols: int | None = None
    outer_border: bool | None = Field(default=None, alias="outerBorder")
    cells: list[GridCellInput] | None = Field(default=None, max_length=144)
    x: float | None = None
    y: float | None = None
    width: float | None = None
    height: float | None = None
    x1: float | None = Field(
        default=None, description="Start/tail (x1,y1) to end/arrowhead tip (x2,y2)."
    )
    y1: float | None = Field(
        default=None, description="Start/tail (x1,y1) to end/arrowhead tip (x2,y2)."
    )
    x2: float | None = Field(
        default=None, description="Start/tail (x1,y1) to end/arrowhead tip (x2,y2)."
    )
    y2: float | None = Field(
        default=None, description="Start/tail (x1,y1) to end/arrowhead tip (x2,y2)."
    )
    cx: float | None = None
    cy: float | None = None
    rx: float | None = None
    ry: float | None = None
    r: float | None = None
    start_deg: float | None = Field(
        default=None,
        alias="startDeg",
        description=(
            "Degrees clockwise from +x right (0=right, 90=down, 270=-90=up; "
            "e.g. 335 to 0 for a 25 deg angle above horizontal)."
        ),
    )
    end_deg: float | None = Field(
        default=None,
        alias="endDeg",
        description=(
            "Degrees clockwise from +x right (0=right, 90=down, 270=-90=up; "
            "e.g. 335 to 0 for a 25 deg angle above horizontal)."
        ),
    )
    points: list[list[float]] | None = None
    closed: bool | None = None
    text: str | None = None
    font_size: float | None = Field(default=None, alias="fontSize")
    align: SketchTextAlign | None = None
    label: str | None = None
    color: str | None = Field(
        default=None,
        description="Stroke color ('red', 'blue', 'green', 'orange', or #hex).",
    )
    dashed: bool | None = None
    stroke_width: float | None = Field(default=None, alias="strokeWidth")
    opacity: float | None = None
    tool: SketchTool | None = None


class SketchInput(StyledInput, PlacedInput):
    space: SketchCoordinateSpace = Field(
        default="local",
        description=(
            "'local' (0..width x 0..height) for new drawings; 'image' to overlay on Image N pixels."
        ),
    )
    image: int = Field(default=1, ge=1, description="1-indexed image number when space='image'.")
    width: float = Field(default=100, gt=0, le=4096)
    height: float = Field(default=100, gt=0, le=4096)
    items: list[FlatSketchItem] = Field(
        min_length=1,
        max_length=80,
        description="Shapes: grid, line, arrow, rect, circle, arc, polygon, text.",
    )
    new_grid: bool = Field(
        default=False,
        description=(
            "Set true ONLY if explicitly asked to create another grid when one already exists."
        ),
    )
    done: Done = False


class DrawSketch(Tool[SketchInput]):
    name = "draw_sketch"
    description = (
        "Draw grids, lines, arrows, rects, circles, arcs, polygons, or text labels. "
        "Use space='local' for new diagrams, or space='image' (with image=N) to draw directly "
        "onto Image N ruler coordinates (strike-throughs, altitudes, vectors, angle markers)."
    )
    input_type = SketchInput
    running_label = "Drawing on the canvas"

    async def run(self, args: SketchInput, context: ToolContext) -> ToolOutcome:
        if args.space == "image":
            snapshot = context.regions.snapshot(args.image - 1)
            if snapshot is None:
                raise ToolInputError(
                    f"There is no Image {args.image}. "
                    f"Available: 1 to {context.regions.image_count()}."
                )
            max_x, max_y = float(snapshot.width_px), float(snapshot.height_px)
            tolerance = float(RegionIndex.EDGE_TOLERANCE_PX)
            bounds_message = (
                f"Sketch item coordinates must stay inside Image {args.image} "
                f"(0..{snapshot.width_px} x 0..{snapshot.height_px} px)."
            )
        else:
            snapshot = None
            max_x, max_y = args.width, args.height
            tolerance = 0.0
            bounds_message = _LOCAL_BOUNDS_MESSAGE

        typed_items = [
            _validate_sketch_item(item, index, max_x, max_y, tolerance, bounds_message)
            for index, item in enumerate(args.items, 1)
        ]
        if not args.new_grid:
            _reject_redundant_grid(typed_items, args, snapshot, context)
        style = args.style_in(context)
        if args.space == "image" and snapshot is not None:
            anchor = args.resolve_anchor(context) if (args.region or args.box) else Anchor()
            placement: Placement = "overlay"
            spec = SketchSpec(
                width=float(snapshot.width_px),
                height=float(snapshot.height_px),
                coordinate_space="image",
                image=args.image - 1,
                items=typed_items,
            )
        else:
            anchor = args.resolve_anchor(context)
            placement = (
                "inside"
                if anchor.region_id is None and anchor.rect is not None and args.side == "auto"
                else args.side
            )
            spec = SketchSpec(width=args.width, height=args.height, items=typed_items)
        proposal = SketchProposal(
            id=new_proposal_id(),
            style=style,
            sketch=spec,
            title=shown_title(args.title, style),
            anchor=anchor,
            placement=placement,
            size=args.size,
        )
        if len(typed_items) == 1 and isinstance(typed_items[0], SketchGridItem):
            grid = typed_items[0]
            label = f"Drew a {grid.rows}x{grid.cols} grid"
        else:
            label = "Drew a sketch"
        return proposed(proposal, done=args.done, label=label, detail=args.title)


def _rects_overlap(a: PixelRect, b: PixelRect) -> bool:
    return (
        a.x < b.x + b.width
        and b.x < a.x + a.width
        and a.y < b.y + b.height
        and b.y < a.y + a.height
    )


def _reject_redundant_grid(
    typed_items: list[SketchItem],
    args: SketchInput,
    snapshot: Any,
    context: ToolContext,
) -> None:
    for typed in typed_items:
        if not isinstance(typed, SketchGridItem):
            continue
        if args.space == "image" and snapshot is not None:
            gx = typed.x if typed.x is not None else 0.0
            gy = typed.y if typed.y is not None else 0.0
            gw = typed.width if typed.width is not None else float(snapshot.width_px)
            gh = typed.height if typed.height is not None else float(snapshot.height_px)
            proposed_rect = PixelRect(x=gx, y=gy, width=gw, height=gh)
            clash = next(
                (
                    board
                    for board in context.regions.active_grids(args.image - 1)
                    if _rects_overlap(proposed_rect, board.rect)
                ),
                None,
            )
        else:
            clash = next(
                (
                    board
                    for board in context.regions.active_grids(0)
                    if board.grid is not None
                    and board.grid.rows == typed.rows
                    and board.grid.cols == typed.cols
                ),
                None,
            )
        if clash is not None and clash.grid is not None:
            raise ToolInputError(
                f"A {clash.grid.rows}x{clash.grid.cols} grid already exists ({clash.id}). "
                "Do NOT redraw the grid to play a move or mark cells; draw only your mark "
                "(circle, line, or text) with space='image' using center=(cx,cy) from the "
                f"Grid {clash.id} cells table in <scene>. "
                "Set new_grid=true only if explicitly asked for a new grid.",
                retryable=True,
            )


def _in_bounds(x: float, y: float, max_x: float, max_y: float, tolerance: float) -> bool:
    return -tolerance <= x <= max_x + tolerance and -tolerance <= y <= max_y + tolerance


def _require_fields(item: FlatSketchItem, index: int, *names: str) -> None:
    missing = [name for name in names if getattr(item, name) is None]
    if missing:
        raise ToolInputError(
            f"Item {index} (kind='{item.kind}') is missing required fields: {', '.join(missing)}."
        )


def _validate_stroke_style(item: FlatSketchItem, index: int) -> dict[str, Any]:
    if item.stroke_width is not None and item.stroke_width <= 0:
        raise ToolInputError(f"Item {index}: `stroke_width` must be positive.")
    if item.opacity is not None and not (0.0 <= item.opacity <= 1.0):
        raise ToolInputError(f"Item {index}: `opacity` must be between 0 and 1.")
    return {
        "color": item.color,
        "dashed": item.dashed,
        "stroke_width": item.stroke_width,
        "opacity": item.opacity,
        "tool": item.tool,
    }


def _validate_sketch_item(
    item: FlatSketchItem,
    index: int,
    max_x: float,
    max_y: float,
    tolerance: float,
    bounds_message: str,
) -> SketchItem:
    if item.kind == "grid":
        _require_fields(item, index, "rows", "cols")
        assert item.rows is not None and item.cols is not None
        if not (1 <= item.rows <= 12 and 1 <= item.cols <= 12):
            raise ToolInputError(f"Item {index}: grid `rows` and `cols` must be between 1 and 12.")
        if item.width is not None and item.width <= 0:
            raise ToolInputError("Grid `width` must be positive.")
        if item.height is not None and item.height <= 0:
            raise ToolInputError("Grid `height` must be positive.")
        if (
            item.x is not None
            or item.y is not None
            or item.width is not None
            or item.height is not None
        ):
            gx = item.x if item.x is not None else 0.0
            gy = item.y if item.y is not None else 0.0
            gw = item.width if item.width is not None else 0.0
            gh = item.height if item.height is not None else 0.0
            if not (
                _in_bounds(gx, gy, max_x, max_y, tolerance)
                and _in_bounds(gx + gw, gy + gh, max_x, max_y, tolerance)
            ):
                raise ToolInputError(bounds_message)
        cells: list[SketchGridCell] = []
        for cell in item.cells or []:
            if not (0 <= cell.row < item.rows and 0 <= cell.col < item.cols):
                raise ToolInputError(
                    f"Grid cell ({cell.row}, {cell.col}) is outside {item.rows}x{item.cols} bounds."
                )
            text = cell.text.strip()[:24]
            if not text:
                raise ToolInputError(
                    f"Grid cell ({cell.row}, {cell.col}) `text` must not be empty."
                )
            cells.append(SketchGridCell(row=cell.row, col=cell.col, text=text, color=cell.color))
        return SketchGridItem(
            rows=item.rows,
            cols=item.cols,
            outer_border=bool(item.outer_border) if item.outer_border is not None else False,
            cells=cells,
            x=item.x,
            y=item.y,
            width=item.width,
            height=item.height,
            color=item.color,
        )

    if item.kind == "line":
        _require_fields(item, index, "x1", "y1", "x2", "y2")
        assert item.x1 is not None and item.y1 is not None
        assert item.x2 is not None and item.y2 is not None
        if not (
            _in_bounds(item.x1, item.y1, max_x, max_y, tolerance)
            and _in_bounds(item.x2, item.y2, max_x, max_y, tolerance)
        ):
            raise ToolInputError(bounds_message)
        return SketchLineItem(
            x1=item.x1,
            y1=item.y1,
            x2=item.x2,
            y2=item.y2,
            **_validate_stroke_style(item, index),
        )

    if item.kind == "arrow":
        _require_fields(item, index, "x1", "y1", "x2", "y2")
        assert item.x1 is not None and item.y1 is not None
        assert item.x2 is not None and item.y2 is not None
        if not (
            _in_bounds(item.x1, item.y1, max_x, max_y, tolerance)
            and _in_bounds(item.x2, item.y2, max_x, max_y, tolerance)
        ):
            raise ToolInputError(bounds_message)
        return SketchArrowItem(
            x1=item.x1,
            y1=item.y1,
            x2=item.x2,
            y2=item.y2,
            label=item.label,
            **_validate_stroke_style(item, index),
        )

    if item.kind == "rect":
        _require_fields(item, index, "x", "y", "width", "height")
        assert item.x is not None and item.y is not None
        assert item.width is not None and item.height is not None
        if item.width <= 0 or item.height <= 0:
            raise ToolInputError(f"Item {index} (rect): `width` and `height` must be positive.")
        if not (
            _in_bounds(item.x, item.y, max_x, max_y, tolerance)
            and _in_bounds(item.x + item.width, item.y + item.height, max_x, max_y, tolerance)
        ):
            raise ToolInputError(bounds_message)
        return SketchRectItem(
            x=item.x,
            y=item.y,
            width=item.width,
            height=item.height,
            label=item.label,
            **_validate_stroke_style(item, index),
        )

    if item.kind == "circle":
        rx = item.rx if item.rx is not None else item.r
        if item.cx is None or item.cy is None or rx is None:
            raise ToolInputError(
                f"Item {index} (kind='circle') requires `cx`, `cy`, and `rx` (or `r`)."
            )
        if rx <= 0 or (item.ry is not None and item.ry <= 0):
            raise ToolInputError(f"Item {index} (circle): radii must be positive.")
        if not _in_bounds(item.cx, item.cy, max_x, max_y, tolerance):
            raise ToolInputError(bounds_message)
        return SketchCircleItem(
            cx=item.cx,
            cy=item.cy,
            rx=rx,
            ry=item.ry,
            label=item.label,
            **_validate_stroke_style(item, index),
        )

    if item.kind == "arc":
        radius = item.r if item.r is not None else item.rx
        if item.cx is None or item.cy is None or radius is None:
            raise ToolInputError(
                f"Item {index} (kind='arc') requires `cx`, `cy`, `r`, `start_deg`, and `end_deg`."
            )
        _require_fields(item, index, "start_deg", "end_deg")
        assert item.start_deg is not None and item.end_deg is not None
        if radius <= 0:
            raise ToolInputError(f"Item {index} (arc): `r` must be positive.")
        if not _in_bounds(item.cx, item.cy, max_x, max_y, tolerance):
            raise ToolInputError(bounds_message)
        return SketchArcItem(
            cx=item.cx,
            cy=item.cy,
            r=radius,
            start_deg=item.start_deg,
            end_deg=item.end_deg,
            label=item.label,
            **_validate_stroke_style(item, index),
        )

    if item.kind == "polygon":
        if not item.points or not (2 <= len(item.points) <= 40):
            raise ToolInputError(
                f"Item {index} (kind='polygon') requires `points` with 2 to 40 [x, y] pairs."
            )
        pairs: list[tuple[float, float]] = []
        for point in item.points:
            if len(point) != 2:
                raise ToolInputError(f"Item {index} (polygon): each point must be [x, y].")
            px, py = float(point[0]), float(point[1])
            if not _in_bounds(px, py, max_x, max_y, tolerance):
                raise ToolInputError(bounds_message)
            pairs.append((px, py))
        return SketchPolygonItem(
            points=pairs,
            closed=True if item.closed is None else item.closed,
            label=item.label,
            **_validate_stroke_style(item, index),
        )

    _require_fields(item, index, "x", "y", "text")
    assert item.x is not None and item.y is not None and item.text is not None
    text = item.text.strip()[:80]
    if not text:
        raise ToolInputError(f"Item {index} (text): `text` must not be empty.")
    if item.font_size is not None and item.font_size <= 0:
        raise ToolInputError(f"Item {index} (text): `font_size` must be positive.")
    if not _in_bounds(item.x, item.y, max_x, max_y, tolerance):
        raise ToolInputError(bounds_message)
    return SketchTextItem(
        x=item.x,
        y=item.y,
        text=text,
        color=item.color,
        font_size=item.font_size,
        align=item.align,
    )


def _looks_like_ascii_grid(source: str) -> bool:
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


class NodeInput(BaseModel):
    id: str
    label: str | None = Field(default=None, description="Shown instead of id.")


class EdgeInput(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_: str = Field(alias="from")
    to: str
    label: str | None = Field(default=None, description="Optional edge label/weight.")


class GraphInput(StyledInput, PlacedInput):
    nodes: list[NodeInput] = Field(min_length=1, max_length=200)
    edges: list[EdgeInput] = Field(max_length=2_000)
    directed: bool
    layout: Literal["circle", "layered", "grid", "force"] = Field(
        default="circle",
        description="'layered' for trees/DAGs, 'force' for >12 nodes.",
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
        description="'circle'/'cross' for mistake, 'check' for correct, others to call out."
    )
    note: str | None = Field(
        default=None,
        max_length=200,
        description="Short note next to the mark.",
    )
    color: str | None = Field(
        default=None,
        max_length=32,
        description="Optional color ('red', 'green', 'blue', 'orange', or #hex).",
    )
    done: Done = False


class Annotate(Tool[AnnotateInput]):
    name = "annotate"
    description = (
        "Mark user work with a shape and short note. Omit box to mark the whole region "
        "(e.g. an image or block); pass box only for one sub-line."
    )
    input_type = AnnotateInput
    running_label = "Marking up your work"

    async def run(self, args: AnnotateInput, context: ToolContext) -> ToolOutcome:
        target = args.resolve(context.regions)
        if target.region_id:
            resolved = context.regions.find(target.region_id)
            if resolved is not None and resolved.kind == "annotation":
                raise ToolInputError(
                    "Cannot annotate an existing annotation; target the work region itself "
                    "or erase the old annotation."
                )
        proposal = AnnotateProposal(
            id=new_proposal_id(),
            target=target,
            style=args.style,
            note=args.note,
            color=args.color,
        )
        return proposed(
            proposal, done=args.done, label=ANNOTATION_LABELS[args.style], detail=args.note
        )


class EraseInput(BaseModel):
    regions: list[str] = Field(
        min_length=1,
        max_length=MAX_REGIONS,
        description=(
            "Region or section ids to remove. Do not pass a frame id to delete content inside it."
        ),
    )
    erase_frame: bool = Field(
        default=False,
        description="Set true ONLY if explicitly asked to delete a drawn box frame itself.",
    )
    done: Done = False


class Erase(Tool[EraseInput]):
    name = "erase"
    description = (
        "Remove regions or PENDING results. Never pass a frame id unless deleting the box itself."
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
                    and not is_structural_region(region)
                    and region.kind not in ("pdf-page", "image")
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
        if not args.erase_frame:
            for region in found.values():
                if is_frame_region(region):
                    children = context.regions.frame_children(region)
                    if children and not any(child.id in found for child in children):
                        child_ids = ", ".join(child.id for child in children)
                        raise ToolInputError(
                            f"'{region.id}' is a drawn box frame containing {child_ids}. "
                            "Pass those child region ids instead, or set erase_frame=true to "
                            "delete the frame itself."
                        )
        context.regions.mark_erased(found.values())
        proposal = EraseProposal(id=new_proposal_id(), region_ids=list(found))
        count = len(found)
        noun = "1 item" if count == 1 else f"{count} items"
        if all(region.pending for region in found.values()):
            label = "Took back 1 result" if count == 1 else f"Took back {count} results"
        else:
            label = f"Suggested erasing {noun}"
        return proposed(proposal, done=args.done, label=label)
