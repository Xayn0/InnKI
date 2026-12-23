"""Lookup over the regions of one request's canvas: what the agent is allowed to refer to.

A region's rectangle is in pixels of the image that shows it, so naming the region also settles
which image a box belongs to.
"""

from collections.abc import Iterable, Sequence

from app.agent.protocol import CanvasContext, ContextRegion, PixelRect


class RegionIndex:
    # Handwriting overshoots its bounding box a little, and so do model coordinates.
    EDGE_TOLERANCE_PX = 16

    def __init__(self, canvas: CanvasContext) -> None:
        self._regions = {region.id: region for region in canvas.regions}
        self._gone: set[str] = set()

    def find(self, region_id: str) -> ContextRegion | None:
        return self._regions.get(region_id.strip())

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
