from pydantic import BaseModel, Field

from app.agent.protocol import (
    MAX_REGIONS,
    Anchor,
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
from app.agent.tools.canvas import (
    Done,
    SizedInput,
    StyledInput,
    Title,
    new_proposal_id,
    proposed,
    shown_title,
)
from app.agent.tools.markdown import clean_markdown

NOT_REPLACEABLE: dict[ContextRegionKind, str] = {"pdf-page": "a PDF page", "image": "a picture"}


def _find_replaceable(region_ids: list[str], context: ToolContext) -> list[ContextRegion]:
    found = {id_: require_region(context.regions, id_) for id_ in region_ids}
    if gone := [id_ for id_, region in found.items() if context.regions.is_gone(region)]:
        raise ToolInputError(
            f"You already replaced {', '.join(gone)}, and a region can be replaced only once. "
            "Leave it out. If nothing else is left to do, stop here."
        )
    return list(found.values())


def _expand_target_regions(
    region_ids: list[str],
    context: ToolContext,
    *,
    allow_images: bool = False,
) -> list[ContextRegion]:
    found: dict[str, ContextRegion] = {}
    for id_ in region_ids:
        section_items = context.regions.section_regions(id_)
        if section_items is not None:
            excluded = ("pdf-page",) if allow_images else tuple(NOT_REPLACEABLE)
            writable = [
                region
                for region in section_items
                if not region.pending
                and not region.id.startswith("frame-")
                and region.kind not in excluded
                and region.content != "A line that divides the page"
            ]
            if not writable:
                noun = "movable items" if allow_images else "replaceable writing"
                raise ToolInputError(f"Section '{id_}' has no {noun}.")
            for region in writable:
                found[region.id] = region
        else:
            region = require_region(context.regions, id_)
            found[region.id] = region
    if gone := [id_ for id_, region in found.items() if context.regions.is_gone(region)]:
        raise ToolInputError(
            f"You already replaced {', '.join(gone)}, and a region can be replaced only once. "
            "Leave it out. If nothing else is left to do, stop here."
        )
    return list(found.values())


class RedoInput(StyledInput, SizedInput):
    regions: list[str] = Field(
        min_length=1,
        max_length=MAX_REGIONS,
        description="Id of the PENDING result. Several, if they become one.",
    )
    title: Title = Field(default=None, description="Plain text, no LaTeX.")
    markdown: str = Field(
        max_length=20_000,
        description="The complete new version. Markdown with tables and $...$ or $$...$$ LaTeX.",
    )
    done: Done = False


class RedoResults(Tool[RedoInput]):
    name = "redo_results"
    description = (
        "Put a new version in place of a PENDING result of yours "
        "(by hand, shorter, corrected). One call per result."
    )
    input_type = RedoInput
    running_label = "Writing it again"

    async def run(self, args: RedoInput, context: ToolContext) -> ToolOutcome:
        found = _find_replaceable(args.regions, context)
        for region in found:
            if not region.pending:
                raise ToolInputError(
                    f"'{region.id}' is not PENDING. Use replace_regions to change canvas content, "
                    "or write_on_canvas to add something."
                )
        style = args.style_in(context)
        proposal = ReplaceProposal(
            id=new_proposal_id(),
            style=style,
            region_ids=[region.id for region in found],
            markdown=clean_markdown(args.markdown, style),
            title=shown_title(args.title, style),
            size=args.size,
        )
        context.regions.mark_gone(found)
        return proposed(proposal, done=args.done, label="Wrote it again", detail=args.title)


class ReplaceInput(StyledInput, SizedInput):
    regions: list[str] = Field(
        min_length=1,
        max_length=MAX_REGIONS,
        description=(
            "ALL region ids that make up the work being replaced, or a section id "
            "(e.g. 'section-2') to replace all writable regions in that section. "
            "Never omit parts of the replaced work, and never include a frame- border "
            "or drawing you want to keep."
        ),
    )
    title: Title = Field(
        default=None,
        description="Plain text heading written by the user, omitted from `markdown`.",
    )
    markdown: str = Field(
        max_length=20_000,
        description=(
            "The complete replacement content for these regions (keeping all steps and meaning; "
            "preserve user mistakes when tidying and report them in mistakes)."
        ),
    )
    mistakes: list[str] = Field(
        default_factory=list,
        max_length=10,
        description=(
            "Short sentence per wrong step (sent to chat; `markdown` keeps the line). "
            "Omit or pass [] if all right."
        ),
    )
    done: Done = False


class ReplaceRegions(Tool[ReplaceInput]):
    name = "replace_regions"
    description = (
        "Replace user content (handwriting or blocks) in place: tidy, reorganize, condense, "
        "lay out side-by-side, shrink, rewrite, or convert style. Pass ALL region ids "
        "(or a section id like 'section-2') belonging to the replaced work so nothing old is "
        "left behind."
    )
    input_type = ReplaceInput
    running_label = "Writing a clean version"

    async def run(self, args: ReplaceInput, context: ToolContext) -> ToolOutcome:
        found = _expand_target_regions(args.regions, context)
        for region in found:
            if region.kind in NOT_REPLACEABLE:
                raise ToolInputError(
                    f"'{region.id}' is {NOT_REPLACEABLE[region.kind]}, which has to stay. "
                    "Leave it out, or use write_on_canvas next to it."
                )
        style = args.style_in(context)
        proposal = ReplaceProposal(
            id=new_proposal_id(),
            style=style,
            region_ids=[region.id for region in found],
            markdown=clean_markdown(args.markdown, style),
            title=shown_title(args.title, style),
            size=args.size,
        )
        context.regions.mark_gone(found)
        return proposed(
            proposal,
            done=args.done,
            label="Suggested a clean version",
            detail=args.title,
            remark=" ".join(args.mistakes) or None,
        )


class SectionInput(BaseModel):
    title: Title = Field(default=None, description="Plain text, no LaTeX.")
    markdown: str = Field(
        max_length=20_000,
        description="Markdown with tables and $...$ or $$...$$ LaTeX. Do not repeat the title.",
    )


class CreateCanvasInput(StyledInput):
    title: str = Field(min_length=1, max_length=120, description="Name of the new canvas.")
    sections: list[SectionInput] = Field(min_length=1, max_length=40)
    done: Done = False


class CreateCanvas(Tool[CreateCanvasInput]):
    name = "create_canvas"
    description = (
        "Create a new separate canvas and fill it. "
        "Only when asked for a new canvas, page, document, or study sheet."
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
        return DocumentSection(
            title=section.title, markdown=clean_markdown(section.markdown, style)
        )
    except ToolInputError as error:
        raise ToolInputError(f"Section {number}: {error}") from error


class MoveInput(SizedInput):
    regions: list[str] = Field(
        min_length=1,
        max_length=MAX_REGIONS,
        description=(
            "Ids of content regions to move or resize, or one PENDING result. "
            "Never pass a `frame-` id unless moving the box itself."
        ),
    )
    to_region: str | None = Field(
        default=None,
        description=(
            "Destination region id (e.g. `frame-1`). "
            "Omit when resizing in place or giving a free `box`."
        ),
    )
    box: PixelRect | None = Field(
        default=None,
        description=(
            "Part of `to_region` (or blank area in image 1) in pixels. Omit for whole `to_region`."
        ),
    )
    side: Placement = Field(
        default="inside",
        description=(
            "'inside' for a drawn box or blank space; or 'right', 'below', 'left', 'above', 'auto'."
        ),
    )
    scale: float | None = Field(
        default=None,
        ge=0.2,
        le=5.0,
        description=(
            "Numeric scale multiplier (e.g. 2 or 3 for '3x bigger', 0.5 for half). "
            "Use instead of `size` when a specific multiplier is asked."
        ),
    )
    done: Done = False


class MoveRegions(Tool[MoveInput]):
    name = "move_regions"
    description = (
        "Move or uniformly resize existing content or a PENDING result (inside a drawn box, "
        "larger, smaller, or filling a frame). Target the content id (e.g. `ink-2`), never the "
        "`frame-` id unless moving the box border itself. Does not reflow vertical handwriting "
        "horizontally; rewrite side-by-side instead when horizontal layout is requested."
    )
    input_type = MoveInput
    running_label = "Moving it"

    async def run(self, args: MoveInput, context: ToolContext) -> ToolOutcome:
        found = _expand_target_regions(args.regions, context, allow_images=True)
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
                f"Cannot move '{args.to_region}' relative to itself. "
                "Name a different `to_region` or give a `box`."
            )
        in_place = not args.to_region and not args.box
        if in_place:
            if args.size is None and args.scale is None:
                raise ToolInputError(
                    "Give `to_region` (such as a drawn box), `box`, `size`, or `scale`."
                )
            anchor = Anchor()
            placement: Placement = "auto"
        else:
            anchor = RegionTarget(region=args.to_region, box=args.box).resolve(
                context.regions,
                allow_free_box=args.to_region is None and args.box is not None,
                allow_erased_user=True,
            )
            placement = args.side
        proposal = MoveProposal(
            id=new_proposal_id(),
            region_ids=[region.id for region in found],
            anchor=anchor,
            placement=placement,
            size=args.size,
            scale=args.scale,
        )
        context.regions.mark_gone(found)
        verb = ("Resized", "resizing") if in_place else ("Moved", "moving")
        count = len(found)
        label = (
            f"{verb[0]} 1 result"
            if found[0].pending
            else f"Suggested {verb[1]} {'1 item' if count == 1 else f'{count} items'}"
        )
        return proposed(proposal, done=args.done, label=label)
