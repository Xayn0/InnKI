"""Tools that propose changes to the canvas. The user accepts or rejects each one."""

import uuid
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.agent.protocol import (
    AnnotateProposal,
    AnnotationStyle,
    CanvasProposal,
    EditProposal,
    EraseProposal,
    GraphEdge,
    GraphNode,
    GraphProposal,
    GraphSpec,
    Placement,
    WidthHint,
    WriteProposal,
)
from app.agent.regions import RegionIndex
from app.agent.tools.base import RegionTarget, Tool, ToolInputError, ToolOutcome, require_region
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


class PlacedInput(RegionTarget):
    """Input shared by every tool that adds a new block."""

    side: Placement = Field(default="auto", description="Side of the region to put it on.")
    title: str | None = Field(default=None, max_length=120, description="Plain text, no LaTeX.")


# ------------------------------------------- Write -----------------------------------------------


class WriteInput(PlacedInput):
    markdown: str = Field(
        max_length=20_000,
        description="The result only. Markdown with tables and $...$ or $$...$$ LaTeX.",
    )
    width: WidthHint = "medium"
    done: Done = False


class WriteOnCanvas(Tool[WriteInput]):
    name = "write_on_canvas"
    description = (
        "Put a result next to the user's work: a list, table, matrix, value or the next lines of "
        "a derivation. One call per distinct result."
    )
    input_type = WriteInput
    running_label = "Writing on the canvas"

    async def run(self, args: WriteInput, regions: RegionIndex) -> ToolOutcome:
        proposal = WriteProposal(
            id=new_proposal_id(),
            markdown=clean_markdown(args.markdown),
            title=args.title,
            anchor=args.resolve(regions),
            placement=args.side,
            width=args.width,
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


class GraphInput(PlacedInput):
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

    async def run(self, args: GraphInput, regions: RegionIndex) -> ToolOutcome:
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
        proposal = GraphProposal(
            id=new_proposal_id(),
            graph=graph,
            title=args.title,
            anchor=args.resolve(regions),
            placement=args.side,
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

    async def run(self, args: AnnotateInput, regions: RegionIndex) -> ToolOutcome:
        proposal = AnnotateProposal(
            id=new_proposal_id(),
            target=args.resolve(regions),
            style=args.style,
            note=args.note,
        )
        label = ANNOTATION_LABELS[args.style]
        return proposed(proposal, done=args.done, label=label, detail=args.note)


# --------------------------------------- Edit and erase ------------------------------------------


class EditInput(BaseModel):
    region: str = Field(description="Id of a region of kind 'block'.")
    title: str | None = Field(
        default=None,
        max_length=120,
        description="New title, plain text. Omit it if the old one still fits.",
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

    async def run(self, args: EditInput, regions: RegionIndex) -> ToolOutcome:
        region = require_region(regions, args.region)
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
    regions: list[str] = Field(min_length=1, description="Region ids.")
    done: Done = False


class Erase(Tool[EraseInput]):
    name = "erase"
    description = "Remove regions. Only when the user asked for something to be removed."
    input_type = EraseInput
    running_label = "Choosing what to erase"

    async def run(self, args: EraseInput, regions: RegionIndex) -> ToolOutcome:
        ids = list(dict.fromkeys(require_region(regions, id_).id for id_ in args.regions))
        proposal = EraseProposal(id=new_proposal_id(), region_ids=ids)
        count = "1 item" if len(ids) == 1 else f"{len(ids)} items"
        return proposed(proposal, done=args.done, label=f"Suggested erasing {count}")
