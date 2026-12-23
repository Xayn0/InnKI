"""Wire protocol between the InnKI frontend and the agent API.

Mirrors ``frontend/src/features/ai/protocol.ts`` exactly. Change both files together.

The server only ever sees *snapshot pixels*: (0, 0) is the top-left corner of the snapshot
image in the request. The client maps pixels back to canvas coordinates. The server never
mutates documents. It streams ``proposal`` events that the user accepts or rejects.

JSON keys are camelCase on the wire; Python attributes are snake_case.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class WireModel(BaseModel):
    """Base for every protocol model: camelCase JSON, snake_case Python, unknown keys rejected."""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
    )

    def to_wire(self) -> dict:
        return self.model_dump(by_alias=True, exclude_none=True)


# --------------------------------------------------------------------------------------------
# Request
# --------------------------------------------------------------------------------------------

AgentMode = Literal["agent", "ask"]
ContextRegionKind = Literal["ink", "block", "text", "annotation", "pdf-page", "image"]
ImageMediaType = Literal["image/png", "image/jpeg", "image/webp"]


class PixelRect(WireModel):
    x: float
    y: float
    width: float = Field(ge=0)
    height: float = Field(ge=0)


class ContextRegion(WireModel):
    """Something on the canvas the agent can refer to (an ink cluster, a block, a PDF page...)."""

    id: str = Field(min_length=1, max_length=64)
    kind: ContextRegionKind
    rect: PixelRect
    selected: bool = False
    content: str | None = Field(default=None, max_length=20_000)


class Snapshot(WireModel):
    image_base64: str = Field(min_length=1, max_length=8_000_000)
    media_type: ImageMediaType
    width_px: int = Field(gt=0, le=4096)
    height_px: int = Field(gt=0, le=4096)


class CanvasContext(WireModel):
    document_title: str = Field(default="Untitled", max_length=200)
    focus: Literal["selection", "viewport"]
    snapshot: Snapshot
    regions: list[ContextRegion] = Field(default_factory=list, max_length=500)
    pdf_text: str | None = Field(default=None, max_length=60_000)


class ChatTurn(WireModel):
    role: Literal["user", "assistant"]
    text: str = Field(max_length=20_000)


class AgentRunRequest(WireModel):
    instruction: str = Field(min_length=1, max_length=4_000)
    mode: AgentMode = "agent"
    model: str = Field(default="auto", max_length=64)
    history: list[ChatTurn] = Field(default_factory=list, max_length=40)
    canvas: CanvasContext


# --------------------------------------------------------------------------------------------
# Shared canvas content specs (mirror canvas/model/types.ts)
# --------------------------------------------------------------------------------------------

AnnotationStyle = Literal["circle", "underline", "arrow", "highlight", "check", "cross"]
Placement = Literal["auto", "right", "below", "left", "above"]
WidthHint = Literal["narrow", "medium", "wide"]


class GraphNode(WireModel):
    id: str
    label: str


class GraphEdge(WireModel):
    # "from" is a Python keyword, hence the explicit alias.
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


class Anchor(WireModel):
    """What new content relates to. ``region_id`` is preferred; ``rect`` is a pixel fallback."""

    region_id: str | None = None
    rect: PixelRect | None = None


# --------------------------------------------------------------------------------------------
# Proposals (discriminated by ``kind``)
# --------------------------------------------------------------------------------------------


class WriteProposal(WireModel):
    id: str
    kind: Literal["write"] = "write"
    markdown: str
    title: str | None = None
    anchor: Anchor
    placement: Placement = "auto"
    width: WidthHint = "medium"


class GraphProposal(WireModel):
    id: str
    kind: Literal["graph"] = "graph"
    graph: GraphSpec
    title: str | None = None
    anchor: Anchor
    placement: Placement = "auto"


class PlotProposal(WireModel):
    id: str
    kind: Literal["plot"] = "plot"
    plot: PlotSpec
    title: str | None = None
    anchor: Anchor
    placement: Placement = "auto"


class AnnotateProposal(WireModel):
    id: str
    kind: Literal["annotate"] = "annotate"
    target: Anchor
    style: AnnotationStyle
    note: str | None = None


class EditProposal(WireModel):
    id: str
    kind: Literal["edit"] = "edit"
    block_id: str
    markdown: str
    # None keeps the title the block has.
    title: str | None = None


class EraseProposal(WireModel):
    id: str
    kind: Literal["erase"] = "erase"
    region_ids: list[str] = Field(min_length=1)


CanvasProposal = Annotated[
    WriteProposal | GraphProposal | PlotProposal | AnnotateProposal | EditProposal | EraseProposal,
    Field(discriminator="kind"),
]


# --------------------------------------------------------------------------------------------
# Events (discriminated by ``type``; sent as SSE ``event: <type>`` / ``data: <json>``)
# --------------------------------------------------------------------------------------------


class ModelRef(WireModel):
    id: str
    label: str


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
    RunStarted | MessageDelta | Activity | ProposalEvent | RunCompleted | RunFailed,
    Field(discriminator="type"),
]


# --------------------------------------------------------------------------------------------
# Models catalog
# --------------------------------------------------------------------------------------------


class ModelInfo(WireModel):
    id: str
    label: str
    tier: Literal["fast", "balanced", "deep"]
    available: bool


class ModelsResponse(WireModel):
    models: list[ModelInfo]


# --------------------------------------------------------------------------------------------
# User credentials ("bring your own AI")
#
# Signed-in users store their key once via PUT /api/credentials/{provider}; it is encrypted at
# rest and used automatically for their runs. Guests keep the key in tab memory and send it per
# request in the headers below; it is used for that request only, never stored or logged.
# --------------------------------------------------------------------------------------------

ProviderId = Literal["openrouter", "anthropic"]


class CredentialInfo(WireModel):
    provider: ProviderId
    connected: bool
    updated_at: str | None = None


class SaveCredentialRequest(WireModel):
    api_key: str = Field(min_length=8, max_length=512)


class CredentialsResponse(WireModel):
    credentials: list[CredentialInfo]


USER_PROVIDER_HEADER = "X-InnKI-Provider"  # ProviderId
USER_API_KEY_HEADER = "X-InnKI-Api-Key"
