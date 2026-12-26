import type { SceneData } from '@/features/canvas/model/types';
import { nextTask } from '@/shared/lib/nextTask';
import { fingerprint } from './fingerprint';

const SLICE_MS = 10;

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
