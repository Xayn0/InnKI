import type { CanvasSnapshot, Rect } from '@/features/canvas';
import type { SnapshotImage } from '../protocol';

const CAPTURE_BUDGET_MS = 4000;

export async function capture(
  render: (area: Rect, index: number) => Promise<CanvasSnapshot>,
  areas: readonly Rect[],
  signal?: AbortSignal,
): Promise<CanvasSnapshot[]> {
  const deadline = performance.now() + CAPTURE_BUDGET_MS;
  const snapshots: CanvasSnapshot[] = [];
  for (let index = 0; index < areas.length; index += 1) {
    if (snapshots.length > 0 && performance.now() > deadline) break;
    snapshots.push(await render(areas[index]!, index));
    signal?.throwIfAborted();
  }
  return snapshots;
}

export function toWireImage(snapshot: CanvasSnapshot): SnapshotImage {
  const { imageBase64, mediaType, widthPx, heightPx } = snapshot;
  return { imageBase64, mediaType, widthPx, heightPx };
}
