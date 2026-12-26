import { nextTask } from '@/shared/lib/nextTask';

const GAP_MS = 200;
const CHECK_EVERY_MS = 50;

let lastWrittenAt = -Infinity;

export function noteWriting(): void {
  lastWrittenAt = performance.now();
}

export function isWriting(): boolean {
  return performance.now() - lastWrittenAt < GAP_MS;
}

export async function pauseInWriting(): Promise<void> {
  await nextTask();
  while (isWriting()) await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY_MS));
}
