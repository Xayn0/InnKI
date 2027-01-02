from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator
from pydantic.alias_generators import to_camel


class WireModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")

    def to_wire(self) -> dict:
        return self.model_dump(by_alias=True, exclude_none=True)


PROTOCOL_VERSION = 7
MAX_REGIONS = 500
MAX_NOTES = 6
MAX_OPENED_NOTES = 3
MAX_LISTED_NOTES = 100
NEW_SECTION = "new-section"

AgentMode = Literal["agent", "ask"]
AnswerStyle = Literal["handwriting", "typed"]
ContextRegionKind = Literal[
    "ink", "ai", "frame", "divider", "block", "text", "image", "pdf-page", "annotation"
]
ImageMediaType = Literal["image/png", "image/jpeg", "image/webp"]
AnnotationStyle = Literal["circle", "underline", "arrow", "highlight", "check", "cross"]
Placement = Literal["auto", "below", "right", "left", "above", "inside", "overlay"]
WidthHint = Literal["narrow", "medium", "wide"]
SizeHint = Literal["fill", "larger", "smaller"]
SketchTool = Literal["pen", "highlighter"]
SketchTextAlign = Literal["left", "center", "right"]
SketchCoordinateSpace = Literal["local", "image"]
ProviderId = Literal[
    "openrouter",
    "anthropic",
    "openai",
    "google",
    "groq",
    "nvidia",
    "mistral",
    "deepseek",
    "xai",
    "custom",
]

USER_PROVIDER_HEADER = "X-InnKI-Provider"
USER_API_KEY_HEADER = "X-InnKI-Api-Key"
USER_BASE_URL_HEADER = "X-InnKI-Base-Url"


class PixelRect(WireModel):
    x: float
    y: float
    width: float = Field(ge=0)
    height: float = Field(ge=0)


class GridDimensions(WireModel):
    rows: int = Field(ge=1)
    cols: int = Field(ge=1)
    col_edges: list[float] | None = Field(default=None, min_length=2, max_length=13)
    row_edges: list[float] | None = Field(default=None, min_length=2, max_length=13)

    @model_validator(mode="after")
    def _check_edges(self) -> GridDimensions:
        if self.col_edges is not None and (
            len(self.col_edges) != self.cols + 1
            or any(a >= b for a, b in zip(self.col_edges, self.col_edges[1:], strict=False))
        ):
            raise ValueError("col_edges must have cols + 1 strictly increasing values.")
        if self.row_edges is not None and (
            len(self.row_edges) != self.rows + 1
            or any(a >= b for a, b in zip(self.row_edges, self.row_edges[1:], strict=False))
        ):
            raise ValueError("row_edges must have rows + 1 strictly increasing values.")
        return self


class ContextRegion(WireModel):
    id: str = Field(min_length=1, max_length=64)
    kind: ContextRegionKind
    image: int = Field(default=0, ge=0)
    rect: PixelRect
    selected: bool = False
    pending: bool = False
    content: str | None = Field(default=None, max_length=20_000)
    colors: list[str] | None = Field(default=None, max_length=10)
    author: Literal["user", "ai"] | None = None
    grid: GridDimensions | None = None


class ContextSection(WireModel):
    id: str = Field(min_length=1, max_length=64)
    image: int = Field(default=0, ge=0)
    rect: PixelRect
    region_ids: list[str] = Field(max_length=MAX_REGIONS)
    free_right: float | None = Field(default=None, ge=0)
    free_below: float | None = Field(default=None, ge=0)


class Snapshot(WireModel):
    image_base64: str = Field(min_length=1, max_length=8_000_000)
    media_type: ImageMediaType
    width_px: int = Field(gt=0, le=4096)
    height_px: int = Field(gt=0, le=4096)


class CanvasContext(WireModel):
    document_title: str = Field(default="Untitled", max_length=200)
    focus: Literal["selection", "viewport"]
    snapshot: Snapshot
    scope: Literal["visible", "document"] = "visible"
    more_snapshots: list[Snapshot] = Field(default_factory=list, max_length=5)
    is_complete: bool = True
    regions: list[ContextRegion] = Field(default_factory=list, max_length=MAX_REGIONS)
    sections: list[ContextSection] = Field(default_factory=list, max_length=MAX_REGIONS)
    pdf_text: str | None = Field(default=None, max_length=60_000)


class AttachedNote(WireModel):
    title: str = Field(max_length=200)
    kind: Literal["draft", "pdf"]
    text: str | None = Field(default=None, max_length=30_000)
    snapshots: list[Snapshot] = Field(default_factory=list, max_length=3)
    is_complete: bool = True


class ListedNote(WireModel):
    id: str = Field(min_length=1, max_length=64)
    title: str = Field(max_length=200)
    folder: str | None = Field(default=None, max_length=200)


class PastChange(WireModel):
    what: str = Field(max_length=400)
    state: Literal["pending", "accepted", "rejected", "replaced"]


class ChatTurn(WireModel):
    role: Literal["user", "assistant"]
    text: str = Field(max_length=20_000)
    changes: list[PastChange] = Field(default_factory=list, max_length=20)


class AgentRunRequest(WireModel):
    version: int = 1
    instruction: str = Field(min_length=1, max_length=4_000)
    mode: AgentMode = "agent"
    model: str = Field(default="auto", max_length=200)
    answer_style: AnswerStyle = "typed"
    history: list[ChatTurn] = Field(default_factory=list, max_length=40)
    canvas: CanvasContext
    notes: list[AttachedNote] = Field(default_factory=list, max_length=MAX_NOTES)
    library: list[ListedNote] = Field(default_factory=list, max_length=MAX_LISTED_NOTES)


class GraphNode(WireModel):
    id: str
    label: str


class GraphEdge(WireModel):
    from_: str = Field(alias="from")
    to: str
    label: str | None = None


class GraphSpec(WireModel):
    directed: bool
    nodes: list[GraphNode] = Field(max_length=200)
    edges: list[GraphEdge] = Field(max_length=2_000)
    layout: Literal["circle", "layered", "grid", "force"] = "circle"


class PlotSeries(WireModel):
    label: str
    points: list[tuple[float, float | None]]


class PlotSpec(WireModel):
    x_label: str | None = None
    y_label: str | None = None
    x_range: tuple[float, float]
    y_range: tuple[float, float] | None = None
    series: list[PlotSeries]


class SketchGridCell(WireModel):
    row: int = Field(ge=0, le=11)
    col: int = Field(ge=0, le=11)
    text: str = Field(min_length=1, max_length=24)
    color: str | None = None


class SketchGridItem(WireModel):
    kind: Literal["grid"] = "grid"
    rows: int = Field(ge=1, le=12)
    cols: int = Field(ge=1, le=12)
    outer_border: bool = False
    cells: list[SketchGridCell] = Field(default_factory=list, max_length=144)
    x: float | None = None
    y: float | None = None
    width: float | None = None
    height: float | None = None
    color: str | None = None


class SketchLineItem(WireModel):
    kind: Literal["line"] = "line"
    x1: float
    y1: float
    x2: float
    y2: float
    color: str | None = None
    dashed: bool | None = None
    stroke_width: float | None = Field(default=None, gt=0)
    opacity: float | None = Field(default=None, ge=0, le=1)
    tool: SketchTool | None = None


class SketchArrowItem(WireModel):
    kind: Literal["arrow"] = "arrow"
    x1: float
    y1: float
    x2: float
    y2: float
    label: str | None = None
    color: str | None = None
    dashed: bool | None = None
    stroke_width: float | None = Field(default=None, gt=0)
    opacity: float | None = Field(default=None, ge=0, le=1)
    tool: SketchTool | None = None


class SketchRectItem(WireModel):
    kind: Literal["rect"] = "rect"
    x: float
    y: float
    width: float = Field(gt=0)
    height: float = Field(gt=0)
    label: str | None = None
    color: str | None = None
    dashed: bool | None = None
    stroke_width: float | None = Field(default=None, gt=0)
    opacity: float | None = Field(default=None, ge=0, le=1)
    tool: SketchTool | None = None


class SketchCircleItem(WireModel):
    kind: Literal["circle"] = "circle"
    cx: float
    cy: float
    rx: float = Field(gt=0)
    ry: float | None = Field(default=None, gt=0)
    label: str | None = None
    color: str | None = None
    dashed: bool | None = None
    stroke_width: float | None = Field(default=None, gt=0)
    opacity: float | None = Field(default=None, ge=0, le=1)
    tool: SketchTool | None = None


class SketchArcItem(WireModel):
    kind: Literal["arc"] = "arc"
    cx: float
    cy: float
    r: float = Field(gt=0)
    start_deg: float
    end_deg: float
    label: str | None = None
    color: str | None = None
    dashed: bool | None = None
    stroke_width: float | None = Field(default=None, gt=0)
    opacity: float | None = Field(default=None, ge=0, le=1)
    tool: SketchTool | None = None


class SketchPolygonItem(WireModel):
    kind: Literal["polygon"] = "polygon"
    points: list[tuple[float, float]] = Field(min_length=2, max_length=40)
    closed: bool = True
    label: str | None = None
    color: str | None = None
    dashed: bool | None = None
    stroke_width: float | None = Field(default=None, gt=0)
    opacity: float | None = Field(default=None, ge=0, le=1)
    tool: SketchTool | None = None


class SketchTextItem(WireModel):
    kind: Literal["text"] = "text"
    x: float
    y: float
    text: str = Field(min_length=1, max_length=80)
    color: str | None = None
    font_size: float | None = Field(default=None, gt=0)
    align: SketchTextAlign | None = None


SketchItem = Annotated[
    SketchGridItem
    | SketchLineItem
    | SketchArrowItem
    | SketchRectItem
    | SketchCircleItem
    | SketchArcItem
    | SketchPolygonItem
    | SketchTextItem,
    Field(discriminator="kind"),
]


class SketchSpec(WireModel):
    width: float = Field(default=100, gt=0, le=4096)
    height: float = Field(default=100, gt=0, le=4096)
    coordinate_space: SketchCoordinateSpace | None = None
    image: int | None = Field(default=None, ge=0)
    items: list[SketchItem] = Field(min_length=1, max_length=80)

    @model_validator(mode="after")
    def _default_overlay_image(self) -> SketchSpec:
        if self.coordinate_space == "image" and self.image is None:
            self.image = 0
        return self


class Anchor(WireModel):
    region_id: str | None = None
    rect: PixelRect | None = None


class PlacedProposal(WireModel):
    id: str
    title: str | None = None
    anchor: Anchor
    placement: Placement = "auto"
    size: SizeHint | None = None


class WriteProposal(PlacedProposal):
    kind: Literal["write"] = "write"
    style: AnswerStyle = "typed"
    markdown: str
    width: WidthHint = "medium"


class GraphProposal(PlacedProposal):
    kind: Literal["graph"] = "graph"
    style: AnswerStyle = "typed"
    graph: GraphSpec


class PlotProposal(PlacedProposal):
    kind: Literal["plot"] = "plot"
    style: AnswerStyle = "typed"
    plot: PlotSpec


class SketchProposal(PlacedProposal):
    kind: Literal["sketch"] = "sketch"
    style: AnswerStyle = "typed"
    sketch: SketchSpec


class AnnotateProposal(WireModel):
    id: str
    kind: Literal["annotate"] = "annotate"
    target: Anchor
    style: AnnotationStyle
    note: str | None = None
    color: str | None = None


class EditProposal(WireModel):
    id: str
    kind: Literal["edit"] = "edit"
    block_id: str
    markdown: str
    title: str | None = None


class EraseProposal(WireModel):
    id: str
    kind: Literal["erase"] = "erase"
    region_ids: list[str] = Field(min_length=1)


class ReplaceProposal(WireModel):
    id: str
    kind: Literal["replace"] = "replace"
    style: AnswerStyle = "typed"
    region_ids: list[str] = Field(min_length=1)
    markdown: str
    title: str | None = None
    size: SizeHint | None = None


class DocumentSection(WireModel):
    title: str | None = None
    markdown: str


class DocumentProposal(WireModel):
    id: str
    kind: Literal["document"] = "document"
    style: AnswerStyle = "typed"
    title: str
    sections: list[DocumentSection] = Field(min_length=1)


class MoveProposal(WireModel):
    id: str
    kind: Literal["move"] = "move"
    region_ids: list[str] = Field(min_length=1)
    anchor: Anchor
    placement: Placement = "inside"
    size: SizeHint | None = None
    scale: float | None = Field(default=None, ge=0.2, le=5.0)


CanvasProposal = Annotated[
    WriteProposal
    | GraphProposal
    | PlotProposal
    | SketchProposal
    | AnnotateProposal
    | EditProposal
    | EraseProposal
    | ReplaceProposal
    | DocumentProposal
    | MoveProposal,
    Field(discriminator="kind"),
]


class ModelRef(WireModel):
    id: str
    label: str
    service: str | None = None


class RunStarted(WireModel):
    type: Literal["run.started"] = "run.started"
    run_id: str
    model: ModelRef


class MessageDelta(WireModel):
    type: Literal["message.delta"] = "message.delta"
    text: str


class Activity(WireModel):
    type: Literal["activity"] = "activity"
    id: str
    status: Literal["running", "done", "error"]
    label: str
    detail: str | None = None


class ProposalEvent(WireModel):
    type: Literal["proposal"] = "proposal"
    proposal: CanvasProposal


class NotesRequested(WireModel):
    type: Literal["notes.requested"] = "notes.requested"
    note_ids: list[str]


class Usage(WireModel):
    input_tokens: int
    output_tokens: int


class RunCompleted(WireModel):
    type: Literal["run.completed"] = "run.completed"
    usage: Usage | None = None


class ErrorInfo(WireModel):
    code: str
    message: str


class RunFailed(WireModel):
    type: Literal["run.failed"] = "run.failed"
    error: ErrorInfo


AgentEvent = Annotated[
    RunStarted
    | MessageDelta
    | Activity
    | ProposalEvent
    | NotesRequested
    | RunCompleted
    | RunFailed,
    Field(discriminator="type"),
]


class ModelInfo(WireModel):
    id: str
    label: str
    tier: Literal["fast", "balanced", "deep"]
    available: bool
    is_free: bool = False
    service: str | None = None
    allowance: str | None = None
    price_in: float | None = None
    price_out: float | None = None


class ModelsResponse(WireModel):
    models: list[ModelInfo]
    protocol_version: int = PROTOCOL_VERSION


class CredentialInfo(WireModel):
    provider: ProviderId
    connected: bool
    base_url: str | None = None
    updated_at: str | None = None


class SaveCredentialRequest(WireModel):
    api_key: str = Field(min_length=8, max_length=512)
    base_url: str | None = Field(default=None, max_length=300)


class CredentialsResponse(WireModel):
    credentials: list[CredentialInfo]


class OwnModel(WireModel):
    id: str
    label: str


class OwnModelsResponse(WireModel):
    models: list[OwnModel]
