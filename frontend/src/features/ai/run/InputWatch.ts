/**
 * Notices whether the user is busy with the pen or mouse during a run. Someone who is writing must
 * not have the paper moved away under the pen, while someone who just waits wants to see the result.
 */
const BUSY_MS = 3000;
const EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'wheel'] as const;

export class InputWatch {
  private lastInput = -Infinity;
  private readonly listeners = new AbortController();

  constructor() {
    const options = { capture: true, passive: true, signal: this.listeners.signal };
    for (const event of EVENTS) window.addEventListener(event, this.onInput, options);
  }

  isBusy(): boolean {
    return performance.now() - this.lastInput < BUSY_MS;
  }

  stop(): void {
    this.listeners.abort();
  }

  private readonly onInput = (event: Event): void => {
    const isHover = event.type === 'pointermove' && (event as PointerEvent).buttons === 0;
    // A hovering pen is about to write. A hovering mouse is just resting.
    if (isHover && (event as PointerEvent).pointerType !== 'pen') return;
    this.lastInput = performance.now();
  };
}
