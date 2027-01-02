from typing import Annotated, get_args

from pydantic import BaseModel, BeforeValidator, Field

from app.agent.protocol import (
    MAX_REGIONS,
    Anchor,
    AnswerStyle,
    CanvasProposal,
    ContextRegion,
    ContextRegionKind,
    DocumentProposal,
    DocumentSection,
    EditProposal,
    MoveProposal,
    PixelRect,
    Placement,
    ReplaceProposal,
)
from app.agent.regions import is_divider_region, is_frame_region, is_structural_region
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

NOT_REPLACEABLE: dict[ContextRegionKind, str] = {
    "pdf-page": "a PDF page",
    "image": "a picture",
    "frame": "a drawn box frame",
    "divider": "a section divider",
}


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
            excluded = ("pdf-page",) if allow_images else ("pdf-page", "image")
            writable = [
                region
                for region in section_items
                if not region.pending
                and not is_structural_region(region)
                and region.kind not in excluded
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


class ReplaceInput(StyledInput, SizedInput):
    regions: list[str] = Field(
        min_length=1,
        max_length=MAX_REGIONS,
        description=(
            "Region ids (ink, ai, block, text, pending) or section id to replace in place. "
            "Include every part of the replaced work; omit frames, dividers, images, and PDFs."
        ),
    )
    title: Title = Field(
        default=None,
        description=(
            "Plain text heading, omitted from `markdown`. Omit to keep existing block title."
        ),
    )
    markdown: str = Field(
        max_length=20_000,
        description=(
            "Complete replacement content with $...$/$$...$$ LaTeX. Preserve non-default colors "
            "from <scene> colors=... inline via \\textcolor{color}{...} (works around text and "
            "math, e.g. \\textcolor{red}{Title $Av=\\lambda v$})."
        ),
    )
    mistakes: list[str] = Field(
        default_factory=list,
        max_length=10,
        description="Short sentence per mistake found while tidying (sent to chat).",
    )
    done: Done = False


class ReplaceRegions(Tool[ReplaceInput]):
    name = "replace_regions"
    description = (
        "Replace any editable region (handwriting, AI, typed block, text, PENDING result, or "
        "section) in place atomically: edit, redo, tidy, reorganize, condense, or convert style."
    )
    input_type = ReplaceInput
    running_label = "Updating the canvas"

    async def run(self, args: ReplaceInput, context: ToolContext) -> ToolOutcome:
        found = _expand_target_regions(args.regions, context)
        for region in found:
            if is_frame_region(region):
                children = context.regions.frame_children(region)
                hint = (
                    f" Target {', '.join(child.id for child in children)} instead."
                    if children
                    else " Leave it out, or use write_on_canvas with side='inside'."
                )
                raise ToolInputError(
                    f"'{region.id}' is a drawn box frame, which has to stay.{hint}"
                )
            if is_divider_region(region):
                raise ToolInputError(
                    f"'{region.id}' is a section divider, which has to stay. Leave it out."
                )
            if region.kind in NOT_REPLACEABLE:
                raise ToolInputError(
                    f"'{region.id}' is {NOT_REPLACEABLE[region.kind]}, which has to stay. "
                    "Leave it out, or use write_on_canvas next to it."
                )
        style = args.style_in(context)
        cleaned = clean_markdown(args.markdown, style)
        remark = " ".join(args.mistakes) or None
        if (
            len(found) == 1
            and not found[0].pending
            and found[0].kind == "block"
            and style == "typed"
            and args.size is None
        ):
            proposal: CanvasProposal = EditProposal(
                id=new_proposal_id(),
                block_id=found[0].id,
                markdown=cleaned,
                title=args.title,
            )
            context.regions.mark_gone(found)
            return proposed(
                proposal,
                done=args.done,
                label="Updated a block",
                detail=args.title,
                remark=remark,
            )
        proposal = ReplaceProposal(
            id=new_proposal_id(),
            style=style,
            region_ids=[region.id for region in found],
            markdown=cleaned,
            title=shown_title(args.title, style),
            size=args.size,
        )
        context.regions.mark_gone(found)
        label = (
            "Wrote it again"
            if all(region.pending for region in found)
            else "Suggested a clean version"
        )
        return proposed(
            proposal,
            done=args.done,
            label=label,
            detail=args.title,
            remark=remark,
        )


class SectionInput(BaseModel):
    title: Title = Field(default=None, description="Plain text, no LaTeX.")
    markdown: str = Field(
        max_length=20_000,
        description="Markdown with $...$/$$...$$ LaTeX. Do not repeat the title.",
    )


class CreateCanvasInput(StyledInput):
    title: str = Field(min_length=1, max_length=120, description="Name of the new canvas.")
    sections: list[SectionInput] = Field(min_length=1, max_length=40)
    done: Done = False


class CreateCanvas(Tool[CreateCanvasInput]):
    name = "create_canvas"
    description = "Create a new separate canvas/study sheet when explicitly asked."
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
            "Content ids or one PENDING id to move/resize. Do not pass a frame id for its contents."
        ),
    )
    to_region: str | None = Field(
        default=None,
        description="Destination region id; omit for in-place resize or free `box`.",
    )
    box: PixelRect | None = Field(
        default=None,
        description="Sub-box of `to_region` or free area in image pixels.",
    )
    side: Annotated[
        Placement,
        BeforeValidator(lambda v: v if v in get_args(Placement) else "inside"),
    ] = Field(
        default="inside",
        description="'inside', 'right', 'below', 'left', 'above', or 'auto'.",
    )
    scale: float | None = Field(
        default=None,
        ge=0.2,
        le=5.0,
        description="Scale multiplier (0.2..5.0), e.g. 2 for '2x bigger'.",
    )
    done: Done = False


class MoveRegions(Tool[MoveInput]):
    name = "move_regions"
    description = (
        "Move or uniformly scale existing or PENDING content. Target content ids, not their frame. "
        "Use replace_regions to reflow layout."
    )
    input_type = MoveInput
    running_label = "Moving it"

    async def run(self, args: MoveInput, context: ToolContext) -> ToolOutcome:
        found = _expand_target_regions(args.regions, context, allow_images=True)
        if len(found) > 1 and any(region.pending for region in found):
            raise ToolInputError(
                "Move PENDING results one call at a time, separately from what is on the canvas."
            )
        moving_ids = {region.id for region in found}
        for region in found:
            if region.kind == "pdf-page":
                raise ToolInputError(
                    f"'{region.id}' is a PDF page and cannot be moved. Leave it out."
                )
            if is_frame_region(region):
                children = context.regions.frame_children(region)
                if children and not any(child.id in moving_ids for child in children):
                    child_ids = ", ".join(child.id for child in children)
                    raise ToolInputError(
                        f"'{region.id}' is a drawn box frame containing {child_ids}. "
                        "Target those child region ids instead, or include them with "
                        f"'{region.id}' to move the box and its contents together."
                    )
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
