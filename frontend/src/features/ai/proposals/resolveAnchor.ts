/**
 * Finds the place on the canvas that the AI refers to. Regions are reliable. Pixel boxes are the
 * model's own estimate, so they are snapped to the ink they are meant for.
 */
import {
  inflateRect,
  intersection,
  pickElements,
  rectArea,
  rectCenter,
  rectContainsPoint,
  rectsIntersect,
  rectUnion,
  type CanvasElement,
  type ElementId,
  type Rect,
  type SceneData,
} from '@/features/canvas';
import type { CanvasRegion } from '../context/findRegions';
import { toWorldRect } from '../context/pixelMapping';
import type { RunContext } from '../context/buildRunContext';
import type { Anchor } from '../protocol';

export interface ResolvedAnchor {
  rect: Rect;
  /** The elements at that place, empty for a spot on a page or on blank paper. */
  elementIds: ElementId[];
}

/** Share of a stroke that must lie in the model's box to count as meant. */
const MIN_COVERAGE = 0.5;
/** Model coordinates are a little off, so boxes are grown by this much before snapping. */
const TOLERANCE = 8;

/** Null when the anchor names nothing that exists, or nothing at all. */
export function resolveAnchor(
  anchor: Anchor,
  context: RunContext,
  scene: SceneData,
): ResolvedAnchor | null {
  const { regionId = '' } = anchor;
  const region = context.regions.get(regionId) ?? context.sections.get(regionId);
  const whole = region && currentPlace(region, scene);
  // Pixels are those of the region's image. Without a region, they can only be about the first one.
  const image = context.images[region?.image ?? 0];
  const box = anchor.rect && image && toWorldRect(image, anchor.rect);

  // With both, the box is the exact part of the region that is meant, such as one line of it.
  const isBoxUsable =
    box && (!whole || rectContainsPoint(inflateRect(whole.rect, TOLERANCE), rectCenter(box)));
  if (isBoxUsable) return snapToContent(box, scene);
  return whole ?? null;
}

/** The container that content goes inside, together with the whole region when both are given. */
export function resolveContainer(
  anchor: Anchor,
  context: RunContext,
  scene: SceneData,
): (ResolvedAnchor & { whole?: Rect }) | null {
  const region = anchor.regionId === undefined ? undefined : context.regions.get(anchor.regionId);
  const whole = region && currentPlace(region, scene);
  const image = context.images[region?.image ?? 0];
  const box = anchor.rect && image && toWorldRect(image, anchor.rect);

  const isBoxUsable =
    box && (!whole || rectContainsPoint(inflateRect(whole.rect, TOLERANCE), rectCenter(box)));
  if (isBoxUsable) return { rect: box, elementIds: whole?.elementIds ?? [], whole: whole?.rect };
  return whole ?? null;
}

/** The work that new content is placed next to. Null when there is nothing on the canvas. */
export function resolveNeighbor(
  anchor: Anchor,
  context: RunContext,
  scene: SceneData,
): ResolvedAnchor | null {
  return resolveAnchor(anchor, context, scene) ?? fallbackAnchor(context, scene);
}

/** When the AI gave no usable anchor, content goes next to what the user is working on. */
function fallbackAnchor(context: RunContext, scene: SceneData): ResolvedAnchor | null {
  const regions = [...context.regions.values()];
  const selected = regions.filter((region) => region.selected);
  const visible = regions.filter((region) => region.image === 0);
  const places = (selected.length > 0 ? selected : visible).map((r) => currentPlace(r, scene));
  const rect = rectUnion(places.map((place) => place.rect));
  return rect && { rect, elementIds: places.flatMap((place) => place.elementIds) };
}

/** A region where it is now, or where it was if the user has erased it since. */
function currentPlace(
  { elementIds, bounds }: Pick<CanvasRegion, 'elementIds' | 'bounds'>,
  scene: SceneData,
): ResolvedAnchor {
  const elements = pickElements(scene, elementIds);
  return { rect: rectUnion(elements) ?? bounds, elementIds: elements.map(({ id }) => id) };
}

/** Tightens a rough box around the strokes and text that lie mostly inside it. */
function snapToContent(box: Rect, scene: SceneData): ResolvedAnchor {
  const reach = inflateRect(box, TOLERANCE);
  const meant = Object.values(scene.elements).filter(
    (element) => isWriting(element) && rectsIntersect(element, reach) && isMostlyIn(element, reach),
  );
  return { rect: rectUnion(meant) ?? box, elementIds: meant.map((element) => element.id) };
}

function isWriting(element: CanvasElement): boolean {
  return element.type === 'stroke' || element.type === 'text';
}

function isMostlyIn(element: Rect, box: Rect): boolean {
  // A perfectly straight line has no area, so give every element at least one unit per side.
  const body = {
    x: element.x,
    y: element.y,
    width: Math.max(1, element.width),
    height: Math.max(1, element.height),
  };
  const inside = intersection(body, box);
  return inside !== null && rectArea(inside) / rectArea(body) >= MIN_COVERAGE;
}
