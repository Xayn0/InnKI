"""Lookup over the regions of one request's canvas: what the agent is allowed to refer to.

A region's rectangle is in pixels of the image that shows it, so naming the region also settles
which image a box belongs to.
"""

import math
from collections.abc import Iterable, Sequence

from app.agent.protocol import NEW_SECTION, CanvasContext, ContextRegion, PixelRect


class RegionIndex:
    # Handwriting overshoots its bounding box a little, and so do model coordinates.
    EDGE_TOLERANCE_PX = 16

    def __init__(self, canvas: CanvasContext) -> None:
        self._regions = {region.id: region for region in canvas.regions}
        self._sections = [section.id for section in canvas.sections]
        self._gone: set[str] = set()

    def find(self, region_id: str) -> ContextRegion | None:
        return self._regions.get(region_id.strip())

    def find_section(self, name: str) -> str | None:
        """The id of a section, or that of a new one. None if the app knows nothing of sections."""
        name = name.strip()
        return name if self._sections and name in (*self._sections, NEW_SECTION) else None

    def nearest(self, rect: PixelRect, image: int = 0) -> ContextRegion | None:
        """The work of the user that is closest to a place in an image."""
        there = [
            region
            for region in self._regions.values()
            if region.image == image and not region.pending and not self.is_gone(region)
        ]
        return min(there, key=lambda region: _distance(region.rect, rect), default=None)

    def candidates(self) -> Sequence[ContextRegion]:
        """What can be meant when no region is named: the selected ones, or else all in view."""
        regions = [region for region in self._regions.values() if not region.pending]
        selected = [region for region in regions if region.selected]
        return selected or [region for region in regions if region.image == 0]

    def describe_ids(self) -> str:
        if not self._regions:
            return "The canvas has no regions, so leave `region` out."
        return f"Valid ids: {', '.join(self._regions)}."

    def is_inside(self, rect: PixelRect, region: ContextRegion) -> bool:
        """Whether the center of `rect` lies in the region."""
        center_x = rect.x + rect.width / 2
        center_y = rect.y + rect.height / 2
        outer, slack = region.rect, self.EDGE_TOLERANCE_PX
        return (
            outer.x - slack <= center_x <= outer.x + outer.width + slack
            and outer.y - slack <= center_y <= outer.y + outer.height + slack
        )

    def is_gone(self, region: ContextRegion) -> bool:
        """Whether this run already erased or replaced it."""
        return region.id in self._gone

    def mark_gone(self, regions: Iterable[ContextRegion]) -> None:
        self._gone.update(region.id for region in regions)


def _distance(a: PixelRect, b: PixelRect) -> float:
    dx = max(0.0, b.x - a.x - a.width, a.x - b.x - b.width)
    dy = max(0.0, b.y - a.y - a.height, a.y - b.y - b.height)
    return math.hypot(dx, dy)
