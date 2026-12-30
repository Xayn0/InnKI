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
import { resolveRegionOrSection } from '../context/resolveId';
import type { Anchor } from '../protocol';

export interface ResolvedAnchor {
  rect: Rect;

  elementIds: ElementId[];
}

const MIN_COVERAGE = 0.5;

const TOLERANCE = 8;

export function resolveAnchor(
  anchor: Anchor,
  context: RunContext,
  scene: SceneData,
): ResolvedAnchor | null {
  const { regionId } = anchor;
  const region = resolveRegionOrSection(regionId, context);
  const rawElement = !region && regionId ? scene.elements[regionId] : undefined;
  const whole = region
    ? currentPlace(region, scene)
    : rawElement
      ? { rect: rawElement, elementIds: [rawElement.id] }
      : undefined;

  const image = context.images[region?.image ?? 0];
  const box = anchor.rect && image && toWorldRect(image, anchor.rect);

  const isBoxUsable =
    box && (!whole || rectContainsPoint(inflateRect(whole.rect, TOLERANCE), rectCenter(box)));
  if (isBoxUsable) return snapToContent(box, scene);
  return whole ?? null;
}

export function resolveContainer(
  anchor: Anchor,
  context: RunContext,
  scene: SceneData,
): (ResolvedAnchor & { whole?: Rect; isExplicitBox: boolean; isFrame: boolean }) | null {
  const { regionId = '' } = anchor;
  const region =
    anchor.regionId === undefined ? undefined : resolveRegionOrSection(regionId, context);
  const rawElement = !region && anchor.regionId ? scene.elements[anchor.regionId] : undefined;
  const whole = region
    ? currentPlace(region, scene)
    : rawElement
      ? { rect: rawElement, elementIds: [rawElement.id] }
      : undefined;
  const image = context.images[region?.image ?? 0];
  const box = anchor.rect && image && toWorldRect(image, anchor.rect);
  const isFrame =
    (region !== undefined && 'kind' in region && region.kind === 'frame') ||
    regionId.startsWith('frame-');

  const isBoxUsable =
    box && (!whole || rectContainsPoint(inflateRect(whole.rect, TOLERANCE), rectCenter(box)));
  if (isBoxUsable) {
    return {
      rect: box,
      elementIds: whole?.elementIds ?? [],
      whole: whole?.rect,
      isExplicitBox: true,
      isFrame,
    };
  }
  return whole ? { ...whole, isExplicitBox: false, isFrame } : null;
}

export function resolveNeighbor(
  anchor: Anchor,
  context: RunContext,
  scene: SceneData,
): ResolvedAnchor | null {
  return resolveAnchor(anchor, context, scene) ?? fallbackAnchor(context, scene);
}

function fallbackAnchor(context: RunContext, scene: SceneData): ResolvedAnchor | null {
  const regions = [...context.regions.values()];
  const selected = regions.filter((region) => region.selected);
  const visible = regions.filter((region) => region.image === 0);
  const places = (selected.length > 0 ? selected : visible).map((r) => currentPlace(r, scene));
  const rect = rectUnion(places.map((place) => place.rect));
  return rect && { rect, elementIds: places.flatMap((place) => place.elementIds) };
}

function currentPlace(
  { elementIds, bounds }: Pick<CanvasRegion, 'elementIds' | 'bounds'>,
  scene: SceneData,
): ResolvedAnchor {
  const elements = pickElements(scene, elementIds);
  return { rect: rectUnion(elements) ?? bounds, elementIds: elements.map(({ id }) => id) };
}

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
  const body = {
    x: element.x,
    y: element.y,
    width: Math.max(1, element.width),
    height: Math.max(1, element.height),
  };
  const inside = intersection(body, box);
  return inside !== null && rectArea(inside) / rectArea(body) >= MIN_COVERAGE;
}
