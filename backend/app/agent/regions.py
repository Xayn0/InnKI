import math
from collections.abc import Iterable, Sequence

from app.agent.protocol import NEW_SECTION, CanvasContext, ContextRegion, PixelRect, Snapshot


def is_frame_region(region: ContextRegion) -> bool:
    return region.kind == "frame" or region.id.startswith("frame-")


def is_divider_region(region: ContextRegion) -> bool:
    return region.kind == "divider"


def is_structural_region(region: ContextRegion) -> bool:
    return is_frame_region(region) or is_divider_region(region)


class RegionIndex:
    EDGE_TOLERANCE_PX = 16

    def __init__(self, canvas: CanvasContext) -> None:
        self._regions = {region.id: region for region in canvas.regions}
        self._snapshots: tuple[Snapshot, ...] = (canvas.snapshot, *canvas.more_snapshots)
        self._sections = [section.id for section in canvas.sections]
        self._section_regions: dict[str, list[str]] = {
            section.id: list(section.region_ids) for section in canvas.sections
        }
        self._gone: set[str] = set()
        self._erased_user: list[ContextRegion] = []

    def snapshot(self, image_index: int) -> Snapshot | None:
        if 0 <= image_index < len(self._snapshots):
            return self._snapshots[image_index]
        return None

    def image_count(self) -> int:
        return len(self._snapshots)

    def find(self, region_id: str) -> ContextRegion | None:
        return self._regions.get(region_id.strip())

    def find_section(self, name: str) -> str | None:
        name = name.strip()
        return name if self._sections and name in (*self._sections, NEW_SECTION) else None

    def section_regions(self, name: str) -> list[ContextRegion] | None:
        ids = self._section_regions.get(name.strip())
        if ids is None:
            return None
        return [self._regions[rid] for rid in ids if rid in self._regions]

    def frame_children(self, frame: ContextRegion) -> list[ContextRegion]:
        image_regions = [
            region
            for region in self._regions.values()
            if region.image == frame.image and not self.is_gone(region)
        ]
        frames = sorted(
            (region for region in image_regions if is_frame_region(region)),
            key=lambda region: region.rect.width * region.rect.height,
        )
        children: list[ContextRegion] = []
        for region in image_regions:
            if is_structural_region(region):
                continue
            cx = region.rect.x + region.rect.width / 2
            cy = region.rect.y + region.rect.height / 2
            for candidate in frames:
                box = candidate.rect
                if box.x <= cx <= box.x + box.width and box.y <= cy <= box.y + box.height:
                    if candidate.id == frame.id:
                        children.append(region)
                    break
        return children

    def nearest(self, rect: PixelRect, image: int = 0) -> ContextRegion | None:
        there = [
            region
            for region in self._regions.values()
            if region.image == image and not region.pending and not self.is_gone(region)
        ]
        return min(there, key=lambda region: _distance(region.rect, rect), default=None)

    def active_grids(self, image: int | None = None) -> list[ContextRegion]:
        return [
            region
            for region in self._regions.values()
            if region.grid is not None
            and not self.is_gone(region)
            and (image is None or region.image == image)
        ]

    def candidates(self) -> Sequence[ContextRegion]:
        regions = [region for region in self._regions.values() if not region.pending]
        selected = [region for region in regions if region.selected]
        return selected or [region for region in regions if region.image == 0]

    def describe_ids(self) -> str:
        if not self._regions:
            return "The canvas has no regions, so leave `region` out."
        text = f"Valid ids: {', '.join(self._regions)}."
        if self._sections:
            sections = ", ".join([*self._sections, NEW_SECTION])
            text += f" Sections: {sections}."
        return text

    def is_inside(self, rect: PixelRect, region: ContextRegion) -> bool:
        center_x = rect.x + rect.width / 2
        center_y = rect.y + rect.height / 2
        outer, slack = region.rect, self.EDGE_TOLERANCE_PX
        return (
            outer.x - slack <= center_x <= outer.x + outer.width + slack
            and outer.y - slack <= center_y <= outer.y + outer.height + slack
        )

    def is_gone(self, region: ContextRegion) -> bool:
        return region.id in self._gone

    def mark_gone(self, regions: Iterable[ContextRegion]) -> None:
        self._gone.update(region.id for region in regions)

    def mark_erased(self, regions: Iterable[ContextRegion]) -> None:
        items = list(regions)
        self.mark_gone(items)
        known = {region.id for region in self._erased_user}
        for region in items:
            if not region.pending and region.id not in known:
                self._erased_user.append(region)
                known.add(region.id)

    def erased_user(self) -> tuple[ContextRegion, ...]:
        return tuple(self._erased_user)


def _distance(a: PixelRect, b: PixelRect) -> float:
    dx = max(0.0, b.x - a.x - a.width, a.x - b.x - b.width)
    dy = max(0.0, b.y - a.y - a.height, a.y - b.y - b.height)
    return math.hypot(dx, dy)
