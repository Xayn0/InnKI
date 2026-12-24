/** Tells the AI how the page is divided: which regions are in which section, and where it is free. */
import { rectBottom, rectRight, rectUnion } from '@/features/canvas';
import type { PageSection } from '../page/readPage';
import type { ContextSection } from '../protocol';
import type { ShownRegion, ShownSection } from './buildRunContext';
import { toVisiblePixels, type PixelMapping } from './pixelMapping';

export interface DescribedSection {
  section: ContextSection;
  /** The same on the canvas, for results that name the section. */
  target: ShownSection;
}

/** Leaves out sections that no image shows. */
export function describeSections(
  sections: readonly PageSection[],
  shown: ReadonlyMap<string, ShownRegion>,
  images: readonly PixelMapping[],
): DescribedSection[] {
  return sections.flatMap(({ id, regions, bounds: whole, area }) => {
    const visible = regions.flatMap((region) => shown.get(region.id) ?? []);
    // A long section can be spread over several images. Results are added at its end.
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
