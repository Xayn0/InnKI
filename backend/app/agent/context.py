"""Turns a run request into the messages the model sees: images, regions, PDF text, request.

Canvas text, PDF text and titles are written by other people as often as by the user (a problem
sheet, a pasted page, a file name), so they go inside tags that the system prompt declares to be
material, never instructions.
"""

import base64
import binascii
from collections.abc import Iterable, Sequence

from app.agent.profiles import WHOLE_DOCUMENT_VERSION
from app.agent.protocol import AgentRunRequest, CanvasContext, ChatTurn, ContextRegion, Snapshot
from app.core.errors import InvalidRequest
from app.llm.types import (
    AssistantMessage,
    ImagePart,
    Message,
    PromptSize,
    TextPart,
    UserMessage,
)

IMAGE_SIGNATURES = {
    "image/png": b"\x89PNG\r\n\x1a\n",
    "image/jpeg": b"\xff\xd8\xff",
    "image/webp": b"RIFF",
}

# Enough for any real draft. A canvas full of long blocks would otherwise crowd out the request.
MAX_REGION_TEXT_CHARS = 60_000
# Every step of a run sends the conversation again, so a long one costs its length many times.
MAX_HISTORY_CHARS = 60_000


def check_canvas(canvas: CanvasContext) -> None:
    """Refuse what the protocol model cannot rule out. Raises InvalidRequest."""
    snapshots = [canvas.snapshot, *canvas.more_snapshots]
    for snapshot in snapshots:
        _check_image(snapshot)
    if any(region.image >= len(snapshots) for region in canvas.regions):
        raise InvalidRequest("A region names an image that is not in the request.")


def build_messages(request: AgentRunRequest, prompt_size: PromptSize) -> tuple[Message, ...]:
    """The conversation up to the request. The short one shows the main image and nothing else."""
    canvas = request.canvas
    if prompt_size == "short" and canvas.more_snapshots:
        canvas = _only_main_image(canvas)
    parts: list[TextPart | ImagePart] = []
    for number, snapshot in enumerate([canvas.snapshot, *canvas.more_snapshots], start=1):
        size = f"{snapshot.width_px} x {snapshot.height_px} px"
        parts.append(TextPart(f"Image {number} ({size}):"))
        parts.append(ImagePart(snapshot.media_type, snapshot.image_base64))
    # Older apps send only what is on the screen, without saying so.
    is_whole_document = request.version >= WHOLE_DOCUMENT_VERSION and canvas.is_complete
    parts.append(TextPart(_describe_canvas(canvas, is_whole_document=is_whole_document)))
    if canvas.pdf_text:
        parts.append(TextPart(_quoted("pdf_text", canvas.pdf_text)))
    parts.append(TextPart(f"Request: {request.instruction}"))
    return (*_history(request.history), UserMessage(tuple(parts)))


def _only_main_image(canvas: CanvasContext) -> CanvasContext:
    return canvas.model_copy(
        update={
            "more_snapshots": [],
            "is_complete": False,
            "regions": [region for region in canvas.regions if region.image == 0],
        }
    )


def _check_image(snapshot: Snapshot) -> None:
    """Catch a broken snapshot here, where the client gets a clear answer about it."""
    try:
        data = base64.b64decode(snapshot.image_base64, validate=True)
    except binascii.Error as error:
        raise InvalidRequest("The snapshot is not valid base64.") from error
    if not data.startswith(IMAGE_SIGNATURES[snapshot.media_type]):
        raise InvalidRequest(f"The snapshot is not {snapshot.media_type} data.")


def _history(turns: Sequence[ChatTurn]) -> list[Message]:
    messages: list[Message] = []
    for turn in _latest(turns):
        text = turn.text.strip()
        if turn.role == "user" and text:
            messages.append(UserMessage((TextPart(text),)))
        elif turn.role == "assistant" and messages:
            # A run that only wrote on the canvas has no chat text. Without a stand-in, its
            # request would look unanswered and the model would answer it again.
            messages.append(AssistantMessage(text or "(I answered on the canvas.)"))
    return messages


def _latest(turns: Sequence[ChatTurn]) -> Sequence[ChatTurn]:
    """The most recent turns that fit the budget together."""
    budget = MAX_HISTORY_CHARS
    for start in range(len(turns), 0, -1):
        budget -= len(turns[start - 1].text)
        if budget < 0:
            return turns[start:]
    return turns


def _describe_canvas(canvas: CanvasContext, *, is_whole_document: bool) -> str:
    shown = (
        "the part of the canvas the user selected"
        if canvas.focus == "selection"
        else "the part of the canvas on the user's screen"
    )
    lines = [_quoted("document_title", canvas.document_title), f"Image 1 shows {shown}."]
    image_count = 1 + len(canvas.more_snapshots)
    if image_count > 1:
        others = "Image 2 shows" if image_count == 2 else f"Images 2 to {image_count} show"
        lines.append(f"{others} other parts of the same document, in reading order.")
    lines.append(
        "There is nothing else in the document."
        if is_whole_document
        else "The document is INCOMPLETE here: it can have more parts, which you do not see. When "
        "you summarize it or search it for something, tell the user so."
    )
    for image in range(image_count):
        lines += _list_regions(image, canvas.regions)
    lines += _region_texts(canvas.regions)
    return "\n".join(lines)


def _list_regions(image: int, regions: Iterable[ContextRegion]) -> list[str]:
    in_image = [_describe_region(region) for region in regions if region.image == image]
    if not in_image:
        return [f"Image {image + 1} has no regions."]
    return [f"Regions of image {image + 1}, positions in its pixels:", *in_image]


def _describe_region(region: ContextRegion) -> str:
    r = region.rect
    line = (
        f"- {region.id} ({region.kind}): x {r.x:.0f} to {r.x + r.width:.0f}, "
        f"y {r.y:.0f} to {r.y + r.height:.0f}"
    )
    return f"{line}, SELECTED" if region.selected else line


def _region_texts(regions: Iterable[ContextRegion]) -> list[str]:
    """Source text of the regions that have one, within a fixed budget.

    What the user selected or sees comes first, so it is the last to be cut off.
    """
    budget = MAX_REGION_TEXT_CHARS
    texts: list[str] = []
    for region in sorted(regions, key=lambda region: (not region.selected, region.image)):
        if not region.content:
            continue
        text = region.content
        if len(text) > budget:
            text = f"{text[:budget]}\n[cut off here: too long]"
        budget = max(0, budget - len(region.content))
        texts.append(_quoted("region_text", text, f' id="{region.id}"'))
    return texts


def _quoted(tag: str, text: str, attributes: str = "") -> str:
    """Wrap material in a tag it cannot close by itself."""
    inert = text.replace(f"</{tag}", f"<\\/{tag}")
    return f"<{tag}{attributes}>\n{inert}\n</{tag}>"
