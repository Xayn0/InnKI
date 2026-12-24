/**
 * Whether someone is writing right now. Work that takes the main thread for a moment, such as saving
 * a large document, waits for the gap between two words, because it would be felt in the pen.
 */
import { nextTask } from '@/shared/lib/nextTask';

/** Longer than the time between two strokes of a letter, shorter than between two words. */
const GAP_MS = 200;
const CHECK_EVERY_MS = 50;

let lastWrittenAt = -Infinity;

export function noteWriting(): void {
  lastWrittenAt = performance.now();
}

export function isWriting(): boolean {
  return performance.now() - lastWrittenAt < GAP_MS;
}

/** Resolves in the next gap. The browser can always handle input and repaint before that. */
export async function pauseInWriting(): Promise<void> {
  await nextTask();
  while (isWriting()) await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY_MS));
}
