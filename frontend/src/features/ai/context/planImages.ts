/**
 * Decides which pictures of a document the AI gets: first what the user looks at, in several pictures
 * if one is too small, then, if it is to read all of it, everything else. Pure.
 *
 * The other pictures follow the content instead of dividing the paper into tiles. Empty paper is
 * left out, and a region is cut in two only when it is larger than a whole picture.
 */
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
} from '@/features/canvas';
import { letterHeights, median } from '../page/writingSize';
import { LIMITS, type CanvasContext } from '../protocol';
import type { CanvasRegion } from './findRegions';

/** The longest side of a picture in pixels. The vision model scales larger ones down anyway. */
export const IMAGE_SIDE = 1568;

export interface ImagePlan {
  focus: CanvasContext['focus'];
  /** World rects: what the user looks at, then the others in reading order. */
  images: Rect[];
  /** The index of the one image that each region belongs to. Missing when none shows it. */
  imageOf: ReadonlyMap<CanvasRegion, number>;
  /** Whether every region is shown in full. */
  isComplete: boolean;
}

/* Margins in world units, or for large writing as a share of what fits into one picture. */
/** Surroundings shown around a selection: the lines above usually define its symbols. */
const SELECTION_MARGIN = { units: 180, share: 0.1 };
/** Paper shown around the content of the viewport, so the AI can see which sides are free. */
const CONTENT_MARGIN = { units: 120, share: 0.04 };
/** Just enough that no stroke touches the edge of a picture. */
const EDGE_MARGIN = 16;

/** Letters lower than this many pixels are misread. */
const MIN_LETTER_PX = 14;
/** One picture of the whole screen is worth letters that are smaller by this factor. */
const SCREEN_IN_ONE = 1.4;
/** Heights of letters in world units: of print, and of handwriting when there is none to measure. */
const PRINT_HEIGHT = 12;
const USUAL_HEIGHT = 28;

/** How much paper fits into one picture, in world units, with letters that can still be read. */
export function legibleSide(scene: SceneData): number {
  const elements = Object.values(scene.elements);
  const strokes = elements.filter((element) => element.type === 'stroke');
  const typical = median(letterHeights(strokes)) ?? USUAL_HEIGHT;
  const hasPrint = elements.some(({ type }) => type === 'pdf-page' || type === 'image');
  const letterHeight = hasPrint ? Math.min(typical, PRINT_HEIGHT) : typical;
  return (IMAGE_SIDE / MIN_LETTER_PX) * letterHeight;
}

/**
 * `maxSide` is how much paper fits into one picture, see `legibleSide`. With the scope `visible`,
 * there are only those of the screen or the selection. At most `maxMore` follow the first one.
 */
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
    // Most of a page that is partly on screen is not what the user looks at.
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
    // Of a page that is partly on screen, the user means what is on screen.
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

/* ------------------------------------ What the user looks at ---------------------------------- */

function chooseSubject(regions: readonly CanvasRegion[], viewport: Rect): readonly CanvasRegion[] {
  const selected = regions.filter((region) => region.selected);
  const visible = regions.filter(({ bounds }) => rectsIntersect(bounds, viewport));
  // Whoever looks at empty paper means the work somewhere else on it.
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
    : // Cutting away empty paper gives the writing more pixels, above all when zoomed out.
      intersection(viewport, around(CONTENT_MARGIN));
  // With a pixel per unit or more, the picture is at least as sharp as the screen at 100%.
  const limit = Math.max(maxSide * SCREEN_IN_ONE, IMAGE_SIDE);
  if (area && longestSide(area) <= limit) return completeWriting(area, regions, limit);

  const [nearest] = coverWithSheets(subject, middleOf(viewport), maxSide);
  return nearest ? inflateRect(nearest.bounds, EDGE_MARGIN) : viewport;
}

/** Makes room for writing that the edge of the screen cuts off, unless most of it is elsewhere. */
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

/* ---------------------------------------- Everything else ------------------------------------- */

/** Regions that share a picture. */
interface Sheet {
  bounds: Rect;
  regions: CanvasRegion[];
}

/** How far apart regions in one picture may be, as shares of its side. */
const REACHES = [1 / 8, 1 / 4, 1 / 2, 1];

/** Groups regions into sheets that fit into one picture each, the nearest to `from` first. */
function coverWithSheets(
  regions: readonly CanvasRegion[],
  from: Rect,
  maxSide: number,
  maxSheets: number = LIMITS.moreSnapshots,
): Sheet[] {
  const distance = ({ bounds }: { bounds: Rect }) => rectDistance(bounds, from);
  const nearestFirst = regions.toSorted(
    // Pages and pasted images come before the rest, so that what is written on them joins them.
    (a, b) => Number(isPaper(b)) - Number(isPaper(a)) || distance(a) - distance(b),
  );

  let sheets: Sheet[] = [];
  for (const reach of REACHES) {
    sheets = groupNearby(nearestFirst, maxSide, reach * maxSide);
    // Scattered notes make many small sheets. Then it is better to show the paper between them than
    // to leave some of them out.
    if (sheets.length <= maxSheets) break;
  }
  return sheets.toSorted((a, b) => distance(a) - distance(b));
}

/**
 * Adds one region after the other to the sheet that grows least by it. When not everything can be
 * sent, starting with the nearest ones means that the sheets next to the user's work are full.
 */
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

/* -------------------------------------------- Helpers ----------------------------------------- */

/** Something to write on, which is usually larger than what the user means. */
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
