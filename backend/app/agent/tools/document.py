"""Tools that rework what is there: put something in its place, or start a new canvas.

Only for apps that understand their proposals (see ``agent/profiles.py``).
"""

from pydantic import BaseModel, Field

from app.agent.protocol import (
    MAX_REGIONS,
    AnswerStyle,
    ContextRegion,
    ContextRegionKind,
    DocumentProposal,
    DocumentSection,
    MoveProposal,
    PixelRect,
    Placement,
    ReplaceProposal,
)
from app.agent.tools.base import (
    RegionTarget,
    Tool,
    ToolContext,
    ToolInputError,
    ToolOutcome,
    require_region,
)
from app.agent.tools.canvas import Done, StyledInput, new_proposal_id, proposed, shown_title
from app.agent.tools.markdown import clean_markdown

# Text cannot stand in for these: a page of a problem sheet or a photo is more than what it says.
NOT_REPLACEABLE: dict[ContextRegionKind, str] = {"pdf-page": "a PDF page", "image": "a picture"}


def _find_replaceable(region_ids: list[str], context: ToolContext) -> list[ContextRegion]:
    """The regions of one replacement. If two replacements shared a region, accepting one and
    rejecting the other would lose work.
    """
    found = {id_: require_region(context.regions, id_) for id_ in region_ids}
    if gone := [id_ for id_, region in found.items() if context.regions.is_gone(region)]:
        raise ToolInputError(
            f"You already replaced {', '.join(gone)}, and a region can be replaced only once. "
            "Leave it out. If nothing else is left to do, stop here."
        )
    return list(found.values())


# -------------------------------------------- Redo -----------------------------------------------


class RedoInput(StyledInput):
    regions: list[str] = Field(
        min_length=1,
        max_length=MAX_REGIONS,
        description="Id of the PENDING result. Several, if they become one.",
    )
    title: str | None = Field(default=None, max_length=120, description="Plain text, no LaTeX.")
    markdown: str = Field(
        max_length=20_000,
        description="The complete new version. Markdown with tables and $...$ or $$...$$ LaTeX.",
    )
    done: Done = False


class RedoResults(Tool[RedoInput]):
    name = "redo_results"
    description = (
        "Put a new version in the place of a PENDING result of yours, because the user wants it "
        "different: by hand, shorter, corrected. One call per result."
    )
    input_type = RedoInput
    running_label = "Writing it again"

    async def run(self, args: RedoInput, context: ToolContext) -> ToolOutcome:
        found = _find_replaceable(args.regions, context)
        for region in found:
            if not region.pending:
                raise ToolInputError(
                    f"'{region.id}' is not PENDING. Use replace_regions to change what is on the "
                    "canvas, or write_on_canvas to add something."
                )
        style = args.style_in(context)
        proposal = ReplaceProposal(
            id=new_proposal_id(),
            style=style,
            region_ids=[region.id for region in found],
            markdown=clean_markdown(args.markdown, style),
            title=shown_title(args.title, style),
        )
        context.regions.mark_gone(found)
        return proposed(proposal, done=args.done, label="Wrote it again", detail=args.title)


# ------------------------------------------ Replace ----------------------------------------------


class ReplaceInput(StyledInput):
    regions: list[str] = Field(
        min_length=1,
        max_length=MAX_REGIONS,
        description="Ids of all the regions that make up this one piece. They disappear and "
        "`markdown` takes their place. Never list a region whose content is not in `markdown`, "
        "nor a drawing.",
    )
    title: str | None = Field(
        default=None,
        max_length=120,
        description="Plain text. Only if the user wrote a heading for this piece, which then does "
        "not go in `markdown` as well.",
    )
    markdown: str = Field(
        max_length=20_000,
        description="Everything these regions say, line by line, mistakes included. Markdown with "
        "tables and $...$ or $$...$$ LaTeX.",
    )
    # Required, so that the model has to look for mistakes. Small ones still overlook some.
    mistakes: list[str] = Field(
        max_length=10,
        description="Recompute every step of this piece from the one before. For each wrong one, a "
        "short sentence for the user, such as 'The third line is wrong: 4 · 2 is 8, not 6.' It "
        "goes to the chat, while `markdown` keeps the line as they wrote it. [] if all is right.",
    )
    done: Done = False


class ReplaceRegions(Tool[ReplaceInput]):
    name = "replace_regions"
    description = (
        "Put a clean version in the place of something the user wrote, handwriting included. Only "
        "when they asked to have it tidied, rewritten or changed in place. One call per coherent "
        "piece, such as one derivation or one list."
    )
    input_type = ReplaceInput
    running_label = "Writing a clean version"

    async def run(self, args: ReplaceInput, context: ToolContext) -> ToolOutcome:
        found = _find_replaceable(args.regions, context)
        for region in found:
            if region.kind in NOT_REPLACEABLE:
                raise ToolInputError(
                    f"'{region.id}' is {NOT_REPLACEABLE[region.kind]}, which has to stay. Leave it "
                    "out, or put your text next to it with write_on_canvas."
                )
        style = args.style_in(context)
        proposal = ReplaceProposal(
            id=new_proposal_id(),
            style=style,
            region_ids=[region.id for region in found],
            markdown=clean_markdown(args.markdown, style),
            title=args.title,
        )
        context.regions.mark_gone(found)
        return proposed(
            proposal,
            done=args.done,
            label="Suggested a clean version",
            detail=args.title,
            remark=" ".join(args.mistakes) or None,
        )


# ----------------------------------------- New canvas --------------------------------------------


class SectionInput(BaseModel):
    title: str | None = Field(default=None, max_length=120, description="Plain text, no LaTeX.")
    markdown: str = Field(
        max_length=20_000,
        description="Markdown with tables and $...$ or $$...$$ LaTeX. Do not repeat the title.",
    )


class CreateCanvasInput(StyledInput):
    title: str = Field(
        min_length=1, max_length=120, description="Name of the new canvas. Plain text, no LaTeX."
    )
    sections: list[SectionInput] = Field(
        min_length=1,
        max_length=40,
        description="The complete content from top to bottom, one section per topic.",
    )
    done: Done = False


class CreateCanvas(Tool[CreateCanvasInput]):
    name = "create_canvas"
    description = (
        "Create a new, separate canvas and fill it. The current canvas does not change. Only when "
        "the user asked for a new canvas, page or document, or for a study sheet. One call holds "
        "everything: you cannot add to the new canvas later. It takes text, formulas and tables, "
        "no drawings or plots."
    )
    input_type = CreateCanvasInput
    running_label = "Writing a new canvas"

    async def run(self, args: CreateCanvasInput, context: ToolContext) -> ToolOutcome:
        style = args.style_in(context)
        proposal = DocumentProposal(
            id=new_proposal_id(),
            style=style,
            title=args.title,
            sections=[
                _section(number, section, style) for number, section in enumerate(args.sections, 1)
            ],
        )
        return proposed(proposal, done=args.done, label="Prepared a new canvas", detail=args.title)


def _section(number: int, section: SectionInput, style: AnswerStyle) -> DocumentSection:
    try:
        markdown = clean_markdown(section.markdown, style)
        return DocumentSection(title=section.title, markdown=markdown)
    except ToolInputError as error:
        raise ToolInputError(f"Section {number}: {error}") from error


# -------------------------------------------- Move -----------------------------------------------


class MoveInput(BaseModel):
    regions: list[str] = Field(
        min_length=1,
        max_length=MAX_REGIONS,
        description="Ids of regions on the canvas to move, or one PENDING result alone.",
    )
    to_region: str | None = Field(
        default=None,
        description="Id of the region to place them inside or next to (e.g. a drawn box). "
        "Omit only when giving `box` for a blank space in image 1.",
    )
    box: PixelRect | None = Field(
        default=None,
        description="The part of `to_region` (or a blank space in image 1) in pixels of its "
        "image. Omit for the whole `to_region`.",
    )
    side: Placement = Field(
        default="inside",
        description="Where relative to `to_region` / `box`: 'inside' for a drawn box, circle "
        "or blank space; or 'right', 'below', 'left', 'above', 'auto'.",
    )
    done: Done = False


class MoveRegions(Tool[MoveInput]):
    name = "move_regions"
    description = (
        "Move existing content or a PENDING result to a new spot on the canvas — for example "
        "inside a drawn box or beside another region — without erasing and rewriting it."
    )
    input_type = MoveInput
    running_label = "Moving it"

    async def run(self, args: MoveInput, context: ToolContext) -> ToolOutcome:
        found = _find_replaceable(args.regions, context)
        if len(found) > 1 and any(region.pending for region in found):
            raise ToolInputError(
                "Move PENDING results one call at a time, separately from what is on the canvas."
            )
        for region in found:
            if region.kind == "pdf-page":
                raise ToolInputError(
                    f"'{region.id}' is a PDF page and cannot be moved. Leave it out."
                )
        moving_ids = {region.id for region in found}
        if args.to_region and args.to_region in moving_ids:
            raise ToolInputError(
                f"Cannot move '{args.to_region}' relative to itself. Name a different "
                "`to_region` or give a `box` for the destination."
            )
        if not args.to_region and not args.box:
            raise ToolInputError(
                "Give `to_region` (such as a drawn box) or `box` for where to move it."
            )
        anchor = RegionTarget(region=args.to_region, box=args.box).resolve(
            context.regions,
            allow_free_box=args.to_region is None and args.box is not None,
        )
        proposal = MoveProposal(
            id=new_proposal_id(),
            region_ids=[region.id for region in found],
            anchor=anchor,
            placement=args.side,
        )
        context.regions.mark_gone(found)
        if found[0].pending:
            label = "Moved 1 result"
        else:
            label = (
                "Suggested moving 1 item"
                if len(found) == 1
                else f"Suggested moving {len(found)} items"
            )
        return proposed(proposal, done=args.done, label=label)
