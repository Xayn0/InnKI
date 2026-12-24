import type { SceneData } from '@/features/canvas/model/types';
import { nextTask } from '@/shared/lib/nextTask';
import { fingerprint } from './fingerprint';

const SLICE_MS = 10;

/**
 * The same text for equal canvas states, so that none is kept twice. A page with thousands of strokes
 * takes a while to read, so this happens in short slices, with a `pause` between them.
 */
export async function sceneHash(
  { elements, ...rest }: SceneData,
  pause: () => Promise<void> = nextTask,
): Promise<string> {
  const parts: string[] = [];
  let sliceEnd = performance.now() + SLICE_MS;
  for (const id of Object.keys(elements).sort()) {
    parts.push(`${id}:${fingerprint(elements[id])}`);
    if (performance.now() < sliceEnd) continue;
    await pause();
    sliceEnd = performance.now() + SLICE_MS;
  }
  return fingerprint({ ...rest, parts }) ?? '';
}
