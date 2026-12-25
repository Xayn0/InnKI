"""Wire protocol between the InnKI frontend and the agent API.

Mirrors ``frontend/src/features/ai/protocol.ts`` exactly. Change both files together.

The server only ever sees *snapshot pixels*: (0, 0) is the top-left corner of the image that a
region belongs to (``ContextRegion.image``). The client maps pixels back to canvas coordinates. The
server never mutates documents. It streams ``proposal`` events that the user accepts or rejects.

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


# The newest version of this protocol that the server understands. Apps ask for it before they send
# fields that older servers refuse.
PROTOCOL_VERSION = 5

# --------------------------------------------------------------------------------------------
# Request
# --------------------------------------------------------------------------------------------

AgentMode = Literal["agent", "ask"]
# Written by hand as real ink strokes, or typeset in a block. The request carries the user's
# setting; the model can choose the other one when asked to.
AnswerStyle = Literal["handwriting", "typed"]
ContextRegionKind = Literal["ink", "block", "text", "annotation", "pdf-page", "image"]
ImageMediaType = Literal["image/png", "image/jpeg", "image/webp"]


MAX_REGIONS = 500

# Other notes that go along with a question: three that the user adds, and three that the assistant
# opens.
MAX_NOTES = 6
MAX_OPENED_NOTES = 3
MAX_LISTED_NOTES = 100


class PixelRect(WireModel):
    x: float
    y: float
    width: float = Field(ge=0)
    height: float = Field(ge=0)


class ContextRegion(WireModel):
    """Something on the canvas the agent can refer to (an ink cluster, a block, a PDF page...)."""

    id: str = Field(min_length=1, max_length=64)
    kind: ContextRegionKind
    # The image that shows it: 0 for ``snapshot``, n for ``more_snapshots[n - 1]``.
    image: int = Field(default=0, ge=0)
    # In pixels of that image.
    rect: PixelRect
    selected: bool = False
    # A result of an earlier answer that the user has not accepted yet. The model can take it back
    # or replace it, for example when it is asked to do it differently.
    pending: bool = False
    content: str | None = Field(default=None, max_length=20_000)


class ContextSection(WireModel):
    """A part of the page that the user has set apart, with a line or with a wide gap around it."""

    id: str = Field(min_length=1, max_length=64)
    # The image that shows its regions.
    image: int = Field(default=0, ge=0)
    # What it holds, in pixels of that image.
    rect: PixelRect
    region_ids: list[str] = Field(max_length=MAX_REGIONS)
    # Blank paper in pixels up to the next section or line. None where the page goes on.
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
    # What the user chose to show: only the main snapshot (the default), or the whole document.
    scope: Literal["visible", "document"] = "visible"
    # With scope ``document``: everything outside the main snapshot, in reading order.
    more_snapshots: list[Snapshot] = Field(default_factory=list, max_length=5)
    # False when the document holds more than what is shown.
    is_complete: bool = True
    regions: list[ContextRegion] = Field(default_factory=list, max_length=MAX_REGIONS)
    # In reading order. Empty for apps older than protocol version 4.
    sections: list[ContextSection] = Field(default_factory=list, max_length=MAX_REGIONS)
    pdf_text: str | None = Field(default=None, max_length=60_000)


class AttachedNote(WireModel):
    """Another document of the user, to read only: it has no regions to refer to."""

    title: str = Field(max_length=200)
    kind: Literal["draft", "pdf"]
    # What is typed on it, and the words of its PDF pages.
    text: str | None = Field(default=None, max_length=30_000)
    # Its handwriting and its PDF pages.
    snapshots: list[Snapshot] = Field(default_factory=list, max_length=3)
    # False when the note holds more than what is sent.
    is_complete: bool = True


class ListedNote(WireModel):
    """A document of the user that the model may ask for. Nothing but its name is sent."""

    # Only valid for this request.
    id: str = Field(min_length=1, max_length=64)
    title: str = Field(max_length=200)
    folder: str | None = Field(default=None, max_length=200)


class PastChange(WireModel):
    """Something that an earlier answer did on the canvas, and what became of it."""

    # In words of the app, such as ``wrote by hand, inside the drawn frame: "x = 3"``.
    what: str = Field(max_length=400)
    state: Literal["pending", "accepted", "rejected", "replaced"]


class ChatTurn(WireModel):
    role: Literal["user", "assistant"]
    text: str = Field(max_length=20_000)
    # Empty for apps older than protocol version 5, and for answers from before a reload.
    changes: list[PastChange] = Field(default_factory=list, max_length=20)


class AgentRunRequest(WireModel):
    # Installed apps can be older than the server. What they do not understand, such as ``replace``
    # and ``document`` proposals, is offered only from the version that introduced it.
    version: int = 1
    instruction: str = Field(min_length=1, max_length=4_000)
    mode: AgentMode = "agent"
    # "auto", an id from the catalog, or "own:<provider>:<model>" for the caller's own account.
    model: str = Field(default="auto", max_length=200)
    answer_style: AnswerStyle = "typed"
    history: list[ChatTurn] = Field(default_factory=list, max_length=40)
    canvas: CanvasContext
    # Both are empty for apps older than protocol version 4.
    notes: list[AttachedNote] = Field(default_factory=list, max_length=MAX_NOTES)
    # Only when the user lets the assistant look into other notes by itself, latest first.
    library: list[ListedNote] = Field(default_factory=list, max_length=MAX_LISTED_NOTES)


# --------------------------------------------------------------------------------------------
# Shared canvas content specs (mirror canvas/model/types.ts)
# --------------------------------------------------------------------------------------------

AnnotationStyle = Literal["circle", "underline", "arrow", "highlight", "check", "cross"]
Placement = Literal["auto", "right", "below", "left", "above", "inside"]
WidthHint = Literal["narrow", "medium", "wide"]
# Explicit size preference relative to what is there now (protocol version 4).
SizeHint = Literal["fill", "larger", "smaller"]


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


# As the region of an anchor: a section of its own, below everything else on the page.
NEW_SECTION = "new-section"


class Anchor(WireModel):
    """What new content relates to. ``region_id`` is preferred; ``rect`` is a pixel fallback."""

    # A region, or for new content also a section or ``NEW_SECTION``.
    region_id: str | None = None
    rect: PixelRect | None = None


# --------------------------------------------------------------------------------------------
# Proposals (discriminated by ``kind``)
# --------------------------------------------------------------------------------------------


class WriteProposal(WireModel):
    id: str
    kind: Literal["write"] = "write"
    style: AnswerStyle = "typed"
    markdown: str
    title: str | None = None
    anchor: Anchor
    placement: Placement = "auto"
    width: WidthHint = "medium"
    size: SizeHint | None = None


class GraphProposal(WireModel):
    id: str
    kind: Literal["graph"] = "graph"
    style: AnswerStyle = "typed"
    graph: GraphSpec
    title: str | None = None
    anchor: Anchor
    placement: Placement = "auto"
    size: SizeHint | None = None


class PlotProposal(WireModel):
    id: str
    kind: Literal["plot"] = "plot"
    plot: PlotSpec
    title: str | None = None
    anchor: Anchor
    placement: Placement = "auto"
    size: SizeHint | None = None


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


class ReplaceProposal(WireModel):
    """Puts a clean version in the place of what is there, handwriting included."""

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
    """A new draft beside the current one, with its sections one below the other."""

    id: str
    kind: Literal["document"] = "document"
    style: AnswerStyle = "typed"
    title: str
    sections: list[DocumentSection] = Field(min_length=1)


class MoveProposal(WireModel):
    """Moves or resizes existing or pending regions on the canvas."""

    id: str
    kind: Literal["move"] = "move"
    region_ids: list[str] = Field(min_length=1)
    anchor: Anchor
    placement: Placement = "inside"
    size: SizeHint | None = None


CanvasProposal = Annotated[
    WriteProposal
    | GraphProposal
    | PlotProposal
    | AnnotateProposal
    | EditProposal
    | EraseProposal
    | ReplaceProposal
    | DocumentProposal
    | MoveProposal,
    Field(discriminator="kind"),
]


# --------------------------------------------------------------------------------------------
# Events (discriminated by ``type``; sent as SSE ``event: <type>`` / ``data: <json>``)
# --------------------------------------------------------------------------------------------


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
    """The model needs notes from the ``library`` first. Documents are in the browser, so this ends
    the run, and the app asks the same question again with these notes.
    """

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


# --------------------------------------------------------------------------------------------
# Models catalog
# --------------------------------------------------------------------------------------------


class ModelInfo(WireModel):
    id: str
    label: str
    tier: Literal["fast", "balanced", "deep"]
    # Whether it can answer now. If not, a free model needs a key of this server's, and any other
    # one an AI account of the caller's own.
    available: bool
    is_free: bool = False
    # Who runs it, and how far its free allowance goes. Only for a single free model.
    service: str | None = None
    allowance: str | None = None


class ModelsResponse(WireModel):
    models: list[ModelInfo]
    protocol_version: int = PROTOCOL_VERSION


# --------------------------------------------------------------------------------------------
# User credentials ("bring your own AI")
#
# Signed-in users store their key once via PUT /api/credentials/{provider}; it is encrypted at
# rest and used automatically for their runs. Guests keep the key in tab memory and send it per
# request in the headers below; it is used for that request only, never stored or logged.
# --------------------------------------------------------------------------------------------

# ``custom`` is any other service with an OpenAI-compatible API, at the base URL the user gives.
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


class CredentialInfo(WireModel):
    provider: ProviderId
    connected: bool
    # Only for ``custom``.
    base_url: str | None = None
    updated_at: str | None = None


class SaveCredentialRequest(WireModel):
    api_key: str = Field(min_length=8, max_length=512)
    # Required for ``custom``: https only, up to and without ``/chat/completions``.
    base_url: str | None = Field(default=None, max_length=300)


class CredentialsResponse(WireModel):
    credentials: list[CredentialInfo]


USER_PROVIDER_HEADER = "X-InnKI-Provider"  # ProviderId
USER_API_KEY_HEADER = "X-InnKI-Api-Key"
USER_BASE_URL_HEADER = "X-InnKI-Base-Url"  # only for ``custom``


class OwnModel(WireModel):
    id: str
    label: str


class OwnModelsResponse(WireModel):
    """What the caller's own account offers: GET /api/own-models/{provider}."""

    models: list[OwnModel]
