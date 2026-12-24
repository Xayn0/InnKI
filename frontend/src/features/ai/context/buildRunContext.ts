/**
 * Captures the document for one run, or the part of it that the user is looking at: the wire format
 * for the server, and the way back from its pixel coordinates and region ids to the canvas.
 */
import type { CanvasHandle, CanvasSnapshot, Rect } from '@/features/canvas';
import { nextTask } from '@/shared/lib/nextTask';
import { truncate } from '@/shared/lib/truncate';
import { readPage } from '../page/readPage';
import type { PendingProposal } from '../proposals/PendingProposal';
import { LIMITS, type AnswerStyle, type CanvasContext, type SnapshotImage } from '../protocol';
import { describeSections } from './describeSections';
import type { CanvasRegion } from './findRegions';
import { pendingRegions, withPending } from './pendingRegions';
import { toNearestPixels, toVisiblePixels, type PixelMapping } from './pixelMapping';
import { IMAGE_SIDE, legibleSide, planImages } from './planImages';
import { readPdfText } from './readPdfText';

/** A region that the AI was told about. */
export interface ShownRegion extends CanvasRegion {
  /** Index of the image it belongs to. */
  image: number;
}

/** A section that the AI was told about, as something to put results next to. */
export type ShownSection = Pick<ShownRegion, 'elementIds' | 'bounds' | 'image'>;

export interface RunContext {
  canvas: CanvasContext;
  /** What each image shows, in the order of the request. The first one is what the user sees. */
  images: readonly PixelMapping[];
  regions: ReadonlyMap<string, ShownRegion>;
  sections: ReadonlyMap<string, ShownSection>;
  answerStyle: AnswerStyle;
}

export interface RunSettings {
  scope: CanvasContext['scope'];
  answerStyle: AnswerStyle;
  /** The results that wait for the user's decision. */
  pending: readonly PendingProposal[];
}

/**
 * PDF pages far from the screen have to be rendered first. After this long, the question is more
 * urgent than another picture.
 */
const CAPTURE_BUDGET_MS = 4000;

export async function buildRunContext(
  canvas: CanvasHandle,
  documentTitle: string,
  { scope: chosenScope, answerStyle, pending }: RunSettings,
  signal?: AbortSignal,
): Promise<RunContext> {
  const scene = canvas.getScene();
  const selection = canvas.getSelection();
  const viewport = canvas.getViewportWorldRect();
  // The question should be in the thread before the work on a large document begins.
  await nextTask();

  // Whoever selects something has already said what the question is about.
  const scope = selection.length > 0 ? 'visible' : chosenScope;
  const maxSide = legibleSide(scene);
  const waiting = pendingRegions(pending, scene);
  const page = readPage(scene, selection, maxSide);
  const found = withPending(page.regions, waiting);
  const plan = planImages(found, viewport, maxSide, scope);
  const [snapshots, pdfText] = await Promise.all([
    capture(canvas, plan.images, signal),
    readPdfText(scene, plan.images[0] ?? viewport, scope),
  ]);

  const shown = found
    .flatMap((region) => {
      const image = plan.imageOf.get(region) ?? 0;
      const mapping = snapshots[image];
      const rect = mapping && locate(region, mapping, plan.imageOf.has(region));
      return rect ? [{ region: { ...region, image }, rect }] : [];
    })
    // Sorting is stable, so selected regions stay first within their image.
    .toSorted((a, b) => a.region.image - b.region.image)
    .slice(0, LIMITS.regions);

  const [snapshot, ...moreSnapshots] = snapshots.map(toWireImage);
  if (!snapshot) throw new Error('A plan always has a first image.');
  const regions = new Map(shown.map(({ region }) => [region.id, region]));
  const sections = describeSections(page.sections, regions, snapshots);
  return {
    images: snapshots,
    answerStyle,
    regions,
    sections: new Map(sections.map(({ target, section }) => [section.id, target])),
    canvas: {
      documentTitle: truncate(documentTitle, LIMITS.title) || 'Untitled',
      focus: plan.focus,
      scope,
      snapshot,
      moreSnapshots,
      isComplete:
        plan.isComplete && snapshots.length === plan.images.length && shown.length === found.length,
      regions: shown.map(({ region, rect }) => ({
        id: region.id,
        kind: region.kind,
        image: region.image,
        rect,
        selected: region.selected,
        pending: region.proposalId === undefined ? undefined : true,
        content: region.content,
      })),
      sections: sections.map(({ section }) => section),
      pdfText,
    },
  };
}

/**
 * Where a region is in its image. A pending result is listed even if no image shows it, with a place
 * at the edge: the AI must not write a second version just because the first one is off screen.
 */
function locate(region: CanvasRegion, mapping: PixelMapping, isShown: boolean) {
  const visible = isShown ? toVisiblePixels(mapping, region.bounds) : null;
  if (visible) return visible;
  return region.proposalId === undefined ? null : toNearestPixels(mapping, region.bounds);
}

/**
 * Renders the images one after the other. Each takes a moment of the main thread, and in between, the
 * browser gets to handle the pen.
 */
async function capture(
  canvas: CanvasHandle,
  areas: readonly Rect[],
  signal?: AbortSignal,
): Promise<CanvasSnapshot[]> {
  const deadline = performance.now() + CAPTURE_BUDGET_MS;
  const snapshots: CanvasSnapshot[] = [];
  for (const area of areas) {
    if (snapshots.length > 0 && performance.now() > deadline) break;
    snapshots.push(await canvas.renderSnapshot(area, { maxSidePx: IMAGE_SIDE }));
    signal?.throwIfAborted();
  }
  return snapshots;
}

/** Leaves out the world rect, which the server has no use for. */
function toWireImage(snapshot: CanvasSnapshot): SnapshotImage {
  const { imageBase64, mediaType, widthPx, heightPx } = snapshot;
  return { imageBase64, mediaType, widthPx, heightPx };
}
