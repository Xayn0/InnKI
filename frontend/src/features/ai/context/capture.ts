/** Takes the pictures of a document that go to the AI. */
import type { CanvasSnapshot, Rect } from '@/features/canvas';
import type { SnapshotImage } from '../protocol';

/**
 * PDF pages far from the screen have to be rendered first. After this long, the question is more
 * urgent than another picture.
 */
const CAPTURE_BUDGET_MS = 4000;

/**
 * Renders the images one after the other. Each takes a moment of the main thread, and in between, the
 * browser gets to handle the pen. When that takes too long, the last ones are missing.
 */
export async function capture(
  render: (area: Rect) => Promise<CanvasSnapshot>,
  areas: readonly Rect[],
  signal?: AbortSignal,
): Promise<CanvasSnapshot[]> {
  const deadline = performance.now() + CAPTURE_BUDGET_MS;
  const snapshots: CanvasSnapshot[] = [];
  for (const area of areas) {
    if (snapshots.length > 0 && performance.now() > deadline) break;
    snapshots.push(await render(area));
    signal?.throwIfAborted();
  }
  return snapshots;
}

/** Leaves out the world rect, which the server has no use for. */
export function toWireImage(snapshot: CanvasSnapshot): SnapshotImage {
  const { imageBase64, mediaType, widthPx, heightPx } = snapshot;
  return { imageBase64, mediaType, widthPx, heightPx };
}
