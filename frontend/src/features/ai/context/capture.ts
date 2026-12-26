import type { CanvasSnapshot, Rect } from '@/features/canvas';
import type { SnapshotImage } from '../protocol';

const CAPTURE_BUDGET_MS = 4000;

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

export function toWireImage(snapshot: CanvasSnapshot): SnapshotImage {
  const { imageBase64, mediaType, widthPx, heightPx } = snapshot;
  return { imageBase64, mediaType, widthPx, heightPx };
}
