"""Turns a run request into the messages the model sees: image, regions, PDF text, request.

Canvas text, PDF text and titles are written by other people as often as by the user (a problem
sheet, a pasted page, a file name), so they go inside tags that the system prompt declares to be
material, never instructions.
"""

import base64
import binascii
from collections.abc import Iterable, Sequence

from app.agent.protocol import AgentRunRequest, CanvasContext, ChatTurn, ContextRegion, Snapshot
from app.core.errors import InvalidRequest
from app.llm.types import AssistantMessage, ImagePart, Message, TextPart, UserMessage

IMAGE_SIGNATURES = {
    "image/png": b"\x89PNG\r\n\x1a\n",
    "image/jpeg": b"\xff\xd8\xff",
    "image/webp": b"RIFF",
}

# Enough for any real draft. A canvas full of long blocks would otherwise crowd out the request.
MAX_REGION_TEXT_CHARS = 60_000
# Every step of a run sends the conversation again, so a long one costs its length many times.
MAX_HISTORY_CHARS = 60_000


def build_messages(request: AgentRunRequest) -> tuple[Message, ...]:
    canvas = request.canvas
    _check_image(canvas.snapshot)
    parts = [
        ImagePart(canvas.snapshot.media_type, canvas.snapshot.image_base64),
        TextPart(_describe_canvas(canvas)),
    ]
    if canvas.pdf_text:
        parts.append(TextPart(_quoted("pdf_text", canvas.pdf_text)))
    parts.append(TextPart(f"Request: {request.instruction}"))
    return (*_history(request.history), UserMessage(tuple(parts)))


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


def _describe_canvas(canvas: CanvasContext) -> str:
    size = f"{canvas.snapshot.width_px} x {canvas.snapshot.height_px} px"
    shown = (
        "the part of the canvas the user selected"
        if canvas.focus == "selection"
        else "the part of the canvas on the user's screen"
    )
    lines = [
        _quoted("document_title", canvas.document_title),
        f"The image ({size}) shows {shown}.",
    ]
    if not canvas.regions:
        lines.append("The canvas is empty: there are no regions.")
        return "\n".join(lines)

    lines.append("Regions, positions in image pixels:")
    lines += [_describe_region(region) for region in canvas.regions]
    lines += _region_texts(canvas.regions)
    return "\n".join(lines)


def _describe_region(region: ContextRegion) -> str:
    r = region.rect
    line = (
        f"- {region.id} ({region.kind}): x {r.x:.0f} to {r.x + r.width:.0f}, "
        f"y {r.y:.0f} to {r.y + r.height:.0f}"
    )
    return f"{line}, SELECTED" if region.selected else line


def _region_texts(regions: Iterable[ContextRegion]) -> list[str]:
    """Source text of the regions that have one, selected ones first, within a fixed budget."""
    budget = MAX_REGION_TEXT_CHARS
    texts: list[str] = []
    for region in sorted(regions, key=lambda region: not region.selected):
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
