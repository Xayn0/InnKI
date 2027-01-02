import { rectBottom, rectRight, rectUnion } from '@/features/canvas';
import type { PageSection } from '../page/readPage';
import type { ContextSection } from '../protocol';
import type { ShownRegion, ShownSection } from './buildRunContext';
import type { CanvasRegion } from './findRegions';
import { toVisiblePixels, type PixelMapping } from './pixelMapping';

export interface DescribedSection {
  section: ContextSection;

  target: ShownSection;
}

export function describeSections(
  sections: readonly PageSection[],
  shown: ReadonlyMap<string, ShownRegion>,
  images: readonly PixelMapping[],
  aliasOf?: ReadonlyMap<CanvasRegion, string>,
): DescribedSection[] {
  return sections.flatMap(({ id, regions, bounds: whole, area }) => {
    const visible = regions.flatMap((region) => {
      const id = aliasOf ? aliasOf.get(region) : region.id;
      return id ? (shown.get(id) ?? []) : [];
    });

    const image = Math.max(...visible.map((region) => region.image));
    const mapping = images[image];
    const bounds = rectUnion(
      visible.filter((region) => region.image === image).map((region) => region.bounds),
    );
    const rect = mapping && bounds && toVisiblePixels(mapping, bounds);
    if (!rect) return [];
    const toPixels = (length: number) =>
      Number.isFinite(length)
        ? Math.max(0, Math.round((length * mapping.widthPx) / mapping.worldRect.width))
        : undefined;
    const section: ContextSection = {
      id,
      image,
      rect,
      regionIds: visible.map((region) => region.id),
      freeRight: toPixels(area.right - rectRight(whole)),
      freeBelow: toPixels(area.bottom - rectBottom(whole)),
    };
    const elementIds = visible.flatMap((region) => region.elementIds);
    return [{ section, target: { elementIds, bounds, image } }];
  });
}
