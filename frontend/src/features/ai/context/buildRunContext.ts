/**
 * Captures the whole document for one run, starting with what the user is looking at: the wire
 * format for the server, and the way back from its pixel coordinates and region ids to the canvas.
 */
import type { CanvasHandle, CanvasSnapshot, Rect, SceneData } from '@/features/canvas';
import { extractPdfText } from '@/features/pdf';
import { nextTask } from '@/shared/lib/nextTask';
import { truncate } from '@/shared/lib/truncate';
import { LIMITS, type CanvasContext, type SnapshotImage } from '../protocol';
import { findRegions, type CanvasRegion } from './findRegions';
import { toVisiblePixels, type PixelMapping } from './pixelMapping';
import { IMAGE_SIDE, legibleSide, planImages } from './planImages';

/** A region that the AI was told about. */
export interface ShownRegion extends CanvasRegion {
  /** Index of the image it belongs to. */
  image: number;
}

export interface RunContext {
  canvas: CanvasContext;
  /** What each image shows, in the order of the request. The first one is what the user sees. */
  images: readonly PixelMapping[];
  regions: ReadonlyMap<string, ShownRegion>;
}

/**
 * PDF pages far from the screen have to be rendered first. After this long, the question is more
 * urgent than another picture.
 */
const CAPTURE_BUDGET_MS = 4000;

export async function buildRunContext(
  canvas: CanvasHandle,
  documentTitle: string,
  signal?: AbortSignal,
): Promise<RunContext> {
  const scene = canvas.getScene();
  const selection = canvas.getSelection();
  const viewport = canvas.getViewportWorldRect();
  // The question should be in the thread before the work on a large document begins.
  await nextTask();

  const maxSide = legibleSide(scene);
  const found = findRegions(scene, selection, maxSide);
  const plan = planImages(found, viewport, maxSide);
  const [snapshots, pdfText] = await Promise.all([
    capture(canvas, plan.images, signal),
    readPdfText(scene, plan.images[0]),
  ]);

  const shown = found
    .flatMap((region) => {
      const image = plan.imageOf.get(region);
      const mapping = image === undefined ? undefined : snapshots[image];
      const rect = mapping && toVisiblePixels(mapping, region.bounds);
      return image !== undefined && rect ? [{ region: { ...region, image }, rect }] : [];
    })
    // Sorting is stable, so selected regions stay first within their image.
    .toSorted((a, b) => a.region.image - b.region.image)
    .slice(0, LIMITS.regions);

  const [snapshot, ...moreSnapshots] = snapshots.map(toWireImage);
  if (!snapshot) throw new Error('A plan always has a first image.');
  return {
    images: snapshots,
    regions: new Map(shown.map(({ region }) => [region.id, region])),
    canvas: {
      documentTitle: truncate(documentTitle, LIMITS.title) || 'Untitled',
      focus: plan.focus,
      snapshot,
      moreSnapshots,
      isComplete: plan.isComplete && shown.length === found.length,
      regions: shown.map(({ region: { id, kind, image, selected, content }, rect }) => ({
        id,
        kind,
        image,
        rect,
        selected,
        content,
      })),
      pdfText,
    },
  };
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

async function readPdfText(scene: SceneData, area?: Rect): Promise<string | undefined> {
  const hasPages = Object.values(scene.elements).some((element) => element.type === 'pdf-page');
  if (!hasPages || !area) return undefined;
  return (await extractPdfText(scene, area)) || undefined;
}
