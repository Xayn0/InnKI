/**
 * Captures what the user is looking at for one run: the wire format for the server, and the way
 * back from its pixel coordinates and region ids to the canvas.
 */
import type { CanvasHandle, Rect, SceneData } from '@/features/canvas';
import { extractPdfText } from '@/features/pdf';
import { truncate } from '@/shared/lib/truncate';
import { LIMITS, type CanvasContext } from '../protocol';
import { chooseView } from './chooseView';
import { findRegions, type CanvasRegion } from './findRegions';
import { toVisiblePixels, type PixelMapping } from './pixelMapping';

export interface RunContext {
  canvas: CanvasContext;
  mapping: PixelMapping;
  /** Everything the AI was told about, by region id. */
  regions: ReadonlyMap<string, CanvasRegion>;
}

/** Larger images are scaled down by the vision model anyway. */
const MAX_SNAPSHOT_SIDE = 1568;

export async function buildRunContext(
  canvas: CanvasHandle,
  documentTitle: string,
): Promise<RunContext> {
  const scene = canvas.getScene();
  const selection = canvas.getSelection();
  const { focus, region } = chooseView(scene, selection, canvas.getViewportWorldRect());
  const [snapshot, pdfText] = await Promise.all([
    canvas.renderSnapshot(region, { maxSidePx: MAX_SNAPSHOT_SIDE }),
    readPdfText(scene, region),
  ]);

  const { imageBase64, mediaType, worldRect, widthPx, heightPx } = snapshot;
  const mapping = { worldRect, widthPx, heightPx };
  const regions = findRegions(scene, selection, worldRect).flatMap((found) => {
    const rect = toVisiblePixels(mapping, found.bounds);
    return rect ? [{ found, rect }] : [];
  });

  return {
    mapping,
    regions: new Map(regions.map(({ found }) => [found.id, found])),
    canvas: {
      documentTitle: truncate(documentTitle, LIMITS.title) || 'Untitled',
      focus,
      snapshot: { imageBase64, mediaType, widthPx, heightPx },
      regions: regions.map(({ found: { id, kind, selected, content }, rect }) => ({
        id,
        kind,
        rect,
        selected,
        content,
      })),
      pdfText,
    },
  };
}

async function readPdfText(scene: SceneData, region: Rect): Promise<string | undefined> {
  const hasPages = Object.values(scene.elements).some((element) => element.type === 'pdf-page');
  if (!hasPages) return undefined;
  return (await extractPdfText(scene, region)) || undefined;
}
