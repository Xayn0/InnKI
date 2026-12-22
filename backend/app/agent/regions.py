"""Lookup over the regions of one request's canvas: what the agent is allowed to refer to."""

from app.agent.protocol import CanvasContext, ContextRegion, PixelRect


class RegionIndex:
    # Handwriting overshoots its bounding box a little, and so do model coordinates.
    EDGE_TOLERANCE_PX = 16

    def __init__(self, canvas: CanvasContext) -> None:
        self._regions = {region.id: region for region in canvas.regions}

    @property
    def ids(self) -> list[str]:
        return list(self._regions)

    def find(self, region_id: str) -> ContextRegion | None:
        return self._regions.get(region_id.strip())

    def only_candidate(self) -> ContextRegion | None:
        """The region that must be meant when none is named: the only one, or the only selected."""
        regions = list(self._regions.values())
        candidates = [region for region in regions if region.selected] or regions
        return candidates[0] if len(candidates) == 1 else None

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
