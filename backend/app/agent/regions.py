"""Lookup over the regions of one request's canvas: what the agent is allowed to refer to.

A region's rectangle is in pixels of the image that shows it, so naming the region also settles
which image a box belongs to.
"""

from collections.abc import Sequence

from app.agent.protocol import CanvasContext, ContextRegion, PixelRect


class RegionIndex:
    # Handwriting overshoots its bounding box a little, and so do model coordinates.
    EDGE_TOLERANCE_PX = 16

    def __init__(self, canvas: CanvasContext) -> None:
        self._regions = {region.id: region for region in canvas.regions}
        self._replaced: set[str] = set()

    def find(self, region_id: str) -> ContextRegion | None:
        return self._regions.get(region_id.strip())

    def candidates(self) -> Sequence[ContextRegion]:
        """What can be meant when no region is named: the selected ones, or else all in view."""
        regions = self._regions.values()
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

    def claim_for_replacement(self, region_ids: Sequence[str]) -> list[str]:
        """Reserve regions for one replacement. Returns those that another one already has.

        If two replacements shared a region, accepting one and rejecting the other would lose work.
        """
        taken = [region_id for region_id in region_ids if region_id in self._replaced]
        if not taken:
            self._replaced.update(region_ids)
        return taken
