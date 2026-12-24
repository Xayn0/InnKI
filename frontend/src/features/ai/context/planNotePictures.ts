/** Decides which pictures of another note go along with a question. Pure. */
import {
  inflateRect,
  intersection,
  rectCenter,
  rectUnion,
  type Point,
  type Rect,
  type SceneData,
} from '@/features/canvas';
import { readPage } from '../page/readPage';
import type { CanvasRegion } from './findRegions';
import { legibleSide, planImages, type ImagePlan } from './planImages';

/** Just enough that no stroke touches the edge of a picture. */
const MARGIN = 16;

export interface NotePictures {
  /** World rects. */
  areas: Rect[];
  /** Whether they show everything except for what is typed. */
  isComplete: boolean;
}

/**
 * What is typed goes along as text, so only the rest needs pictures. A draft that does not fit is shown
 * from its start, and where something was added last. The pictures of a PDF begin at `lastView`, which
 * is what the user saw of it last.
 */
export function planNotePictures(
  scene: SceneData,
  lastView: Rect | null,
  maxPictures: number,
): NotePictures {
  const maxSide = legibleSide(scene);
  const regions = readPage(scene, [], maxSide).regions.filter(
    ({ kind }) => kind !== 'block' && kind !== 'text',
  );
  const content = rectUnion(regions.map(({ bounds }) => bounds));
  if (!content) return { areas: [], isComplete: true };

  const page = inflateRect(content, MARGIN);
  /** The part of the page that a picture from this corner shows. */
  const viewFrom = ({ x, y }: Point): Rect =>
    intersection({ x, y, width: maxSide, height: maxSide }, page) ?? page;
  const start = viewFrom(page);
  if (regions.some(({ kind }) => kind === 'pdf-page')) {
    return picturesOf(planImages(regions, lastView ?? start, maxSide, 'document', maxPictures - 1));
  }

  const fromStart = planImages(regions, start, maxSide, 'document', maxPictures - 1);
  const latest = latestRegion(regions, scene);
  if (fromStart.isComplete || !latest || fromStart.imageOf.has(latest)) {
    return picturesOf(fromStart);
  }
  const { x, y } = rectCenter(latest.bounds);
  const around = viewFrom({ x: x - maxSide / 2, y: y - maxSide / 2 });
  const end = planImages(regions, around, maxSide, 'visible', 0).images;
  return { areas: [...fromStart.images.slice(0, maxPictures - 1), ...end], isComplete: false };
}

function picturesOf({ images, isComplete }: ImagePlan): NotePictures {
  return { areas: images, isComplete };
}

/** The one with the newest element. */
function latestRegion(
  regions: readonly CanvasRegion[],
  { elements }: SceneData,
): CanvasRegion | undefined {
  const time = ({ elementIds }: CanvasRegion) =>
    elementIds.reduce((latest, id) => Math.max(latest, elements[id]?.createdAt ?? 0), 0);
  return regions.toSorted((a, b) => time(b) - time(a))[0];
}
