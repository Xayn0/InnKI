"""Draws fake handwriting, so the agent can be evaluated on images like the ones users make."""

import base64
import io
import itertools
import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

FONT_CANDIDATES = (
    "C:/Windows/Fonts/Inkfree.ttf",
    "C:/Windows/Fonts/segoepr.ttf",
    "/System/Library/Fonts/Noteworthy.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
)
PRINT_FONTS = ("C:/Windows/Fonts/times.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf")
INK = (25, 25, 35)
OUTLINE = (120, 110, 190)

Box = tuple[int, int, int, int]  # left, top, right, bottom


class Sheet:
    """What the user sees of their canvas. Everything written on it becomes a region, like in the
    app. `add_part` draws the rest of the document.
    """

    def __init__(self, width: int = 1200, height: int = 800, seed: int = 7) -> None:
        self._image = Image.new("RGB", (width, height), "white")
        self._draw = ImageDraw.Draw(self._image)
        self._random = random.Random(seed)
        self._font_path = next(path for path in FONT_CANDIDATES if Path(path).exists())
        self.boxes: dict[str, Box] = {}
        # What a region is besides ink: its kind, its text, whether it is pending.
        self._details: dict[str, dict] = {}
        self._selected: set[str] = set()
        self._sections: list[dict] = []
        self._region_numbers = itertools.count(1)
        self._frame_numbers = itertools.count(1)
        self._other_parts: list[Sheet] = []
        self._notes: list[tuple[str, Sheet]] = []
        self.scope = "document"
        # Set to False for a document that holds more than is shown.
        self.is_complete = True
        self._pdf_text: list[str] = []
        for x in range(0, width, 32):
            for y in range(0, height, 32):
                self._draw.point((x, y), fill=(200, 200, 205))

    def add_part(self) -> "Sheet":
        """Another part of the same document, shown in an image of its own. Add in reading order."""
        part = Sheet(*self._image.size, seed=self._random.randrange(1000))
        part._region_numbers = self._region_numbers
        self._other_parts.append(part)
        return part

    def add_note(self, title: str) -> "Sheet":
        """Another document that the user adds to the question."""
        note = Sheet(*self._image.size, seed=self._random.randrange(1000))
        self._notes.append((title, note))
        return note

    # ---------------------------------------- Drawing -------------------------------------------

    def write(
        self,
        text: str,
        x: int,
        y: int,
        size: int = 52,
        *,
        selected: bool = False,
        pending: bool = False,
    ) -> str:
        """Write lines of text. `_n` and `^n` set the next character low or high."""
        boxes = [
            self.line(line, x, y + i * int(size * 1.6), size)[0]
            for i, line in enumerate(text.split("\n"))
        ]
        region_id = self.region(boxes, selected=selected)
        if pending:
            self._details[region_id] = {"pending": True, "content": text}
        return region_id

    def line(self, text: str, x: int, y: int, size: int = 52) -> tuple[Box, int]:
        """Write one line without making it a region. Returns its box and the x where it ends."""
        left, top, bottom = x, y + size, y
        shift, scale = 0.0, 1.0
        for character in text:
            if character in "_^":
                shift, scale = (0.45, 0.6) if character == "_" else (-0.15, 0.6)
                continue
            box = self._character(character, x, y + int(shift * size), int(size * scale))
            x = box[2] + int(size * 0.04)
            top, bottom = min(top, box[1]), max(bottom, box[3])
            shift, scale = 0.0, 1.0
        return (left, top, x, bottom), x

    def graph(
        self,
        vertices: dict[str, tuple[int, int]],
        edges: list[tuple[str, str]],
        *,
        selected: bool = False,
    ) -> str:
        """Circles with names, joined by slightly shaky lines."""
        radius = 30
        for start, end in edges:
            (x1, y1), (x2, y2) = vertices[start], vertices[end]
            angle = math.atan2(y2 - y1, x2 - x1)
            dx, dy = radius * math.cos(angle), radius * math.sin(angle)
            self._shaky_line(x1 + dx, y1 + dy, x2 - dx, y2 - dy)
        for name, (x, y) in vertices.items():
            for grow in (0, 1, 2):
                r = radius + grow
                self._draw.ellipse((x - r, y - r, x + r, y + r), outline=INK)
            self._character(name, x - 11, y - 24, 40)
        xs = [x for x, _ in vertices.values()]
        ys = [y for _, y in vertices.values()]
        box = (min(xs) - radius, min(ys) - radius, max(xs) + radius, max(ys) + radius)
        return self.region([box], selected=selected)

    def frame(self, box: Box, *, tilt_bottom: int = 0, gap: int = 0, is_empty: bool = True) -> str:
        """A shaky hand-drawn rectangle, with an optional downward slope along its bottom edge, and
        with gaps at two corners.
        """
        left, top, right, bottom = box
        self._shaky_line(left + gap, top, right, top)
        self._shaky_line(right, top, right, bottom + tilt_bottom)
        self._shaky_line(right, bottom + tilt_bottom, left + gap, bottom)
        self._shaky_line(left, bottom, left, top)
        region_id = f"frame-{next(self._frame_numbers)}"
        self.boxes[region_id] = (left, top, right, max(bottom, bottom + tilt_bottom))
        content = "It is still empty." if is_empty else "It has been drawn around what is in it."
        self._details[region_id] = {"content": f"A frame that the user has drawn. {content}"}
        return region_id

    def divider(self, y: int) -> str:
        """A line across the page, a little crooked, that the user drew to divide it."""
        width, _ = self._image.size
        self._shaky_line(20, y, width - 20, y + 12)
        region_id = self.region([(20, y - 2, width - 20, y + 14)])
        self._details[region_id] = {"content": "A line that divides the page"}
        return region_id

    def section(
        self, *region_ids: str, free_right: int | None = None, free_below: int | None = None
    ) -> str:
        """Tell the agent that these regions belong together, as the app does."""
        left, top, right, bottom = _around([self.boxes[region_id] for region_id in region_ids])
        section_id = f"section-{len(self._sections) + 1}"
        self._sections.append(
            {
                "id": section_id,
                "rect": {"x": left, "y": top, "width": right - left, "height": bottom - top},
                "regionIds": list(region_ids),
                "freeRight": free_right,
                "freeBelow": free_below,
            }
        )
        return section_id

    def block(self, content: str, box: Box, *, pending: bool = False) -> str:
        """A typeset result. Like in the app, the image only shows where it is."""
        region_id = f"block-{len(self._details) + 1}"
        self.boxes[region_id] = box
        self._details[region_id] = {"kind": "block", "content": content, "pending": pending}
        self._draw.rectangle(box, outline=OUTLINE, width=2)
        label = ImageFont.truetype(self._font_path, 18)
        self._draw.text((box[0] + 6, box[1] + 4), region_id, font=label, fill=OUTLINE)
        return region_id

    def pdf_page(self, printed: list[str], extracted: list[str], box: Box) -> str:
        """A printed page. `extracted` is its text as it comes out of the PDF, formulas mangled."""
        number = len(self._pdf_text) + 1
        region_id = f"page-{number}"
        self.boxes[region_id] = box
        self._details[region_id] = {"kind": "pdf-page"}
        self._draw.rectangle(box, fill="white", outline=(170, 170, 170), width=2)
        path = next(path for path in PRINT_FONTS if Path(path).exists())
        for i, line in enumerate(printed):
            position = (box[0] + 40, box[1] + 40 + i * 38)
            self._draw.text(position, line, font=ImageFont.truetype(path, 24), fill="black")
        self._pdf_text.append("\n".join([f"[Page {number}]", *extracted]))
        return region_id

    def region(self, boxes: list[Box], *, selected: bool = False) -> str:
        """Group what was drawn in these boxes into one ink region."""
        region_id = f"ink-{next(self._region_numbers)}"
        self.boxes[region_id] = _around(boxes)
        if selected:
            self._selected.add(region_id)
        return region_id

    def _character(self, character: str, x: int, y: int, size: int) -> Box:
        """One slightly turned and shifted character, because real handwriting is uneven."""
        font = ImageFont.truetype(self._font_path, size)
        advance = max(int(font.getlength(character)), 1)
        if character == " ":
            return (x, y + size // 2, x + advance, y + size // 2)
        tile = Image.new("L", (advance + size, size * 2), 0)
        ImageDraw.Draw(tile).text(
            (size // 2, size // 4),
            character,
            font=font,
            fill=255,
            stroke_width=max(size // 40, 1),
            stroke_fill=255,
        )
        tile = tile.rotate(self._random.uniform(-5, 5), resample=Image.Resampling.BICUBIC)
        left, top = x - size // 2, y - size // 4 + self._random.randint(-2, 2)
        self._image.paste(INK, (left, top), tile)
        ink = tile.getbbox() or (0, 0, advance, size)
        return (left + ink[0], top + ink[1], max(left + ink[2], x + advance), top + ink[3])

    def _shaky_line(self, x1: float, y1: float, x2: float, y2: float) -> None:
        steps = 12
        points = [
            (
                x1 + (x2 - x1) * i / steps + self._random.uniform(-1.5, 1.5),
                y1 + (y2 - y1) * i / steps + self._random.uniform(-1.5, 1.5),
            )
            for i in range(steps + 1)
        ]
        self._draw.line(points, fill=INK, width=4, joint="curve")

    # ---------------------------------------- Request -------------------------------------------

    def pngs(self) -> list[bytes]:
        """The images in the order of the request."""
        notes = [note for _, note in self._notes]
        return [sheet._png() for sheet in (self, *self._other_parts, *notes)]

    def canvas(self) -> dict:
        """The canvas part of a run request, as the client would send it."""
        sheets = (self, *self._other_parts)
        snapshot, *more_snapshots = [sheet._snapshot() for sheet in sheets]
        return {
            "documentTitle": "Scratch",
            "focus": "selection" if self._selected else "viewport",
            "snapshot": snapshot,
            "moreSnapshots": more_snapshots,
            "scope": self.scope,
            "isComplete": self.is_complete,
            "pdfText": "\n\n".join(self._pdf_text) or None,
            "regions": [
                region for image, sheet in enumerate(sheets) for region in sheet._regions(image)
            ],
            "sections": self._sections,
        }

    def notes(self) -> list[dict]:
        """The other notes of a run request."""
        return [
            {"title": title, "kind": "draft", "snapshots": [note._snapshot()]}
            for title, note in self._notes
        ]

    def _png(self) -> bytes:
        buffer = io.BytesIO()
        self._image.save(buffer, "PNG")
        return buffer.getvalue()

    def _snapshot(self) -> dict:
        width, height = self._image.size
        return {
            "imageBase64": base64.b64encode(self._png()).decode(),
            "mediaType": "image/png",
            "widthPx": width,
            "heightPx": height,
        }

    def _regions(self, image: int) -> list[dict]:
        return [
            {
                "id": region_id,
                "kind": "ink",
                "image": image,
                "rect": {"x": x1, "y": y1, "width": x2 - x1, "height": y2 - y1},
                "selected": region_id in self._selected,
                **self._details.get(region_id, {}),
            }
            for region_id, (x1, y1, x2, y2) in self.boxes.items()
        ]


def _around(boxes: list[Box]) -> Box:
    lefts, tops, rights, bottoms = zip(*boxes, strict=True)
    return (min(lefts), min(tops), max(rights), max(bottoms))
