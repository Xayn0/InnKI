/** Scrolls a list while something is dragged near its upper or lower edge. */

/** How close to an edge scrolling starts, in pixels. */
const EDGE = 32;
/** Pixels per second at the edge itself, and beyond it. */
const MAX_SPEED = 900;
/** After a pause of the page, the list must not jump. */
const MAX_FRAME_MS = 50;

interface Extent {
  top: number;
  bottom: number;
}

/** Negative to scroll up. It gets faster toward the edge. */
export function edgeScrollSpeed(y: number, { top, bottom }: Extent): number {
  const above = Math.min(1, (top + EDGE - y) / EDGE);
  const below = Math.min(1, (y - (bottom - EDGE)) / EDGE);
  if (above > 0) return -above * MAX_SPEED;
  return below > 0 ? below * MAX_SPEED : 0;
}

/**
 * Runs until the returned function is called. `getPointerY` returns null when the pointer should not
 * scroll. `onScroll` is also called when something else scrolled the list, such as the wheel.
 */
export function startAutoScroll(
  scroller: HTMLElement,
  getPointerY: () => number | null,
  onScroll: () => void,
): () => void {
  let lastTop = scroller.scrollTop;
  let lastTime = performance.now();
  // Browsers may round `scrollTop`, which would swallow slow movements.
  let remainder = 0;

  const step = (time: number) => {
    const elapsed = Math.min(MAX_FRAME_MS, Math.max(0, time - lastTime));
    lastTime = time;
    const y = getPointerY();
    const speed = y === null ? 0 : edgeScrollSpeed(y, scroller.getBoundingClientRect());
    const wanted = remainder + (speed * elapsed) / 1000;
    const distance = Math.trunc(wanted);
    remainder = speed === 0 ? 0 : wanted - distance;
    if (distance !== 0) scroller.scrollTop += distance;
    if (scroller.scrollTop !== lastTop) {
      lastTop = scroller.scrollTop;
      onScroll();
    }
    frame = requestAnimationFrame(step);
  };
  let frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}
