import type { SceneData } from '@/features/canvas/model/types';
import { nextTask } from '@/shared/lib/nextTask';
import { fingerprint } from './fingerprint';

const SLICE_MS = 10;

/**
 * The same text for equal canvas states, so that none is kept twice. A page with thousands of strokes
 * takes a while to read, so this happens in short slices, and the pen keeps working.
 */
export async function sceneHash({ elements, ...rest }: SceneData): Promise<string> {
  const parts: string[] = [];
  let sliceEnd = performance.now() + SLICE_MS;
  for (const id of Object.keys(elements).sort()) {
    parts.push(`${id}:${fingerprint(elements[id])}`);
    if (performance.now() < sliceEnd) continue;
    await nextTask();
    sliceEnd = performance.now() + SLICE_MS;
  }
  return fingerprint({ ...rest, parts }) ?? '';
}
