/**
 * Pointer events made in the page, for browsers that Playwright cannot send pen or touch input to.
 * They reach the app like real ones, but the browser does not act on them: nothing scrolls or is
 * clicked.
 */
import type { Page } from '@playwright/test';

export interface PointerAction {
  type: 'pointerdown' | 'pointermove' | 'pointerup';
  pointerType: 'pen' | 'touch';
  x: number;
  y: number;
  /** Tells fingers apart. */
  finger?: number;
}

/** Sends the events of one moment and waits for the next frame, as a screen delivers them. */
export function dispatchPointers(page: Page, actions: PointerAction[]): Promise<void> {
  return page.evaluate(async (actions) => {
    const FIRST_ID = 9000;
    const holder = window as Window & { syntheticCaptures?: Map<number, Element> };
    if (!holder.syntheticCaptures) {
      const captures = new Map<number, Element>();
      holder.syntheticCaptures = captures;
      // Browsers refuse to capture a pointer that they do not know themselves.
      const capture = Element.prototype.setPointerCapture;
      Element.prototype.setPointerCapture = function (pointerId) {
        if (pointerId >= FIRST_ID) captures.set(pointerId, this);
        else capture.call(this, pointerId);
      };
    }
    const captures = holder.syntheticCaptures;
    for (const { type, pointerType, x, y, finger = 0 } of actions) {
      const pointerId = FIRST_ID + finger;
      const isDown = type !== 'pointerup';
      const isPen = pointerType === 'pen';
      const target = captures.get(pointerId) ?? document.elementFromPoint(x, y);
      target?.dispatchEvent(
        new PointerEvent(type, {
          pointerId,
          pointerType,
          isPrimary: finger === 0,
          clientX: x,
          clientY: y,
          button: type === 'pointermove' ? -1 : 0,
          buttons: isDown ? 1 : 0,
          pressure: isDown && isPen ? 0.5 : 0,
          width: isPen ? 1 : 16,
          height: isPen ? 1 : 16,
          bubbles: true,
          cancelable: true,
          composed: true,
        }),
      );
      if (!isDown) captures.delete(pointerId);
    }
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }, actions);
}
