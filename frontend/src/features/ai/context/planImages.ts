import {
  inflateRect,
  inReadingOrder,
  intersection,
  rectArea,
  rectCenter,
  rectContainsRect,
  rectDistance,
  rectsIntersect,
  rectUnion,
  type Rect,
  type SceneData,
  letterHeights,
  median,
} from '@/features/canvas';
import { LIMITS, type CanvasContext } from '../protocol';
import type { CanvasRegion } from './findRegions';

export const IMAGE_SIDE = 1568;

export interface ImagePlan {
  focus: CanvasContext['focus'];

  images: Rect[];

  imageOf: ReadonlyMap<CanvasRegion, number>;

  isComplete: boolean;
}

const SELECTION_MARGIN = { units: 180, share: 0.1 };

const CONTENT_MARGIN = { units: 120, share: 0.04 };

const EDGE_MARGIN = 16;

const MIN_LETTER_PX = 20;

const SCREEN_IN_ONE = 1.15;

const PRINT_HEIGHT = 12;
const USUAL_HEIGHT = 28;

export function legibleSide(scene: SceneData): number {
  const elements = Object.values(scene.elements);
  const strokes = elements.filter((element) => element.type === 'stroke');
  const userPen = strokes.filter((stroke) => stroke.tool === 'pen' && stroke.author === 'user');
  const sample = userPen.length >= 5 ? userPen : strokes;
  const typical = median(letterHeights(sample)) ?? USUAL_HEIGHT;
  const hasPrint = elements.some(({ type }) => type === 'pdf-page' || type === 'image');
  const letterHeight = hasPrint ? Math.min(typical, PRINT_HEIGHT) : typical;
  return (IMAGE_SIDE / MIN_LETTER_PX) * letterHeight;
}

export function planImages(
  regions: readonly CanvasRegion[],
  viewport: Rect,
  maxSide: number,
  scope: CanvasContext['scope'],
  maxMore: number = LIMITS.moreSnapshots,
): ImagePlan {
  const subject = chooseSubject(regions, viewport);
  const main = chooseMainImage(subject, regions, viewport, maxSide);
  const isInMain = ({ bounds }: CanvasRegion) => rectContainsRect(main, bounds);
  const missing = (scope === 'document' ? regions : subject).filter((region) => !isInMain(region));
  const sheets = coverWithSheets(
    scope === 'document' ? missing : missing.filter((region) => !isPaper(region)),
    main,
    maxSide,
    maxMore,
  );
  const others = inReadingOrder(sheets.slice(0, maxMore));

  const imageOf = new Map<CanvasRegion, number>();
  others.forEach((sheet, index) => {
    for (const region of sheet.regions) imageOf.set(region, index + 1);
  });
  for (const region of regions) {
    const isVisible = rectsIntersect(region.bounds, main);

    const belongsToMain = isPaper(region) || !imageOf.has(region);
    if (isVisible && belongsToMain) imageOf.set(region, 0);
  }

  return {
    focus: regions.some((region) => region.selected) ? 'selection' : 'viewport',
    images: [main, ...others.map(({ bounds }) => inflateRect(bounds, EDGE_MARGIN))],
    imageOf,
    isComplete: regions.every(
      (region) => isInMain(region) || others.some((sheet) => sheet.regions.includes(region)),
    ),
  };
}

function chooseSubject(regions: readonly CanvasRegion[], viewport: Rect): readonly CanvasRegion[] {
  const selected = regions.filter((region) => region.selected);
  const visible = regions.filter(({ bounds }) => rectsIntersect(bounds, viewport));

  return [selected, visible, regions].find((candidates) => candidates.length > 0) ?? [];
}

function chooseMainImage(
  subject: readonly CanvasRegion[],
  regions: readonly CanvasRegion[],
  viewport: Rect,
  maxSide: number,
): Rect {
  const content = boundsOf(subject);
  if (!content) return viewport;

  const around = ({ units, share }: typeof CONTENT_MARGIN) =>
    inflateRect(content, Math.max(units, share * maxSide));
  const area = subject.some((region) => region.selected)
    ? around(SELECTION_MARGIN)
    : intersection(viewport, around(CONTENT_MARGIN));

  const limit = Math.max(maxSide * SCREEN_IN_ONE, IMAGE_SIDE);
  if (area && longestSide(area) <= limit) return completeWriting(area, regions, limit);

  const [nearest] = coverWithSheets(subject, middleOf(viewport), maxSide);
  return nearest ? inflateRect(nearest.bounds, EDGE_MARGIN) : viewport;
}

function completeWriting(area: Rect, regions: readonly CanvasRegion[], limit: number): Rect {
  const reach = {
    x: area.x - area.width / 2,
    y: area.y - area.height / 2,
    width: area.width * 2,
    height: area.height * 2,
  };
  const cutOff = regions.filter(
    (region) =>
      !isPaper(region) &&
      rectsIntersect(region.bounds, area) &&
      rectContainsRect(reach, region.bounds),
  );
  const whole = rectUnion([area, ...cutOff.map(({ bounds }) => inflateRect(bounds, EDGE_MARGIN))]);
  return whole && longestSide(whole) <= limit ? whole : area;
}

interface Sheet {
  bounds: Rect;
  regions: CanvasRegion[];
}

const REACHES = [1 / 8, 1 / 4, 1 / 2, 1];

function coverWithSheets(
  regions: readonly CanvasRegion[],
  from: Rect,
  maxSide: number,
  maxSheets: number = LIMITS.moreSnapshots,
): Sheet[] {
  const distance = ({ bounds }: { bounds: Rect }) => rectDistance(bounds, from);
  const nearestFirst = regions.toSorted(
    (a, b) => Number(isPaper(b)) - Number(isPaper(a)) || distance(a) - distance(b),
  );

  let sheets: Sheet[] = [];
  for (const reach of REACHES) {
    sheets = groupNearby(nearestFirst, maxSide, reach * maxSide);

    if (sheets.length <= maxSheets) break;
  }
  return sheets.toSorted((a, b) => distance(a) - distance(b));
}

function groupNearby(regions: readonly CanvasRegion[], maxSide: number, reach: number): Sheet[] {
  const sheets: Sheet[] = [];
  for (const region of regions) {
    let best: { sheet: Sheet; joined: Rect; growth: number } | null = null;
    for (const sheet of sheets) {
      const joined = rectUnion([sheet.bounds, region.bounds]);
      const isTooFar = rectDistance(sheet.bounds, region.bounds) > reach;
      if (!joined || isTooFar || longestSide(joined) > maxSide) continue;
      const growth = rectArea(joined) - rectArea(sheet.bounds);
      if (!best || growth < best.growth) best = { sheet, joined, growth };
    }
    if (best) {
      best.sheet.bounds = best.joined;
      best.sheet.regions.push(region);
    } else {
      sheets.push({ bounds: region.bounds, regions: [region] });
    }
  }
  return sheets;
}

function isPaper({ kind }: CanvasRegion): boolean {
  return kind === 'pdf-page' || kind === 'image';
}

function boundsOf(regions: readonly CanvasRegion[]): Rect | null {
  return rectUnion(regions.map(({ bounds }) => bounds));
}

function middleOf(rect: Rect): Rect {
  return { ...rectCenter(rect), width: 0, height: 0 };
}

function longestSide({ width, height }: Rect): number {
  return Math.max(width, height);
}
