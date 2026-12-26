const EDGE = 32;

const MAX_SPEED = 900;

const MAX_FRAME_MS = 50;

interface Extent {
  top: number;
  bottom: number;
}

export function edgeScrollSpeed(y: number, { top, bottom }: Extent): number {
  const above = Math.min(1, (top + EDGE - y) / EDGE);
  const below = Math.min(1, (y - (bottom - EDGE)) / EDGE);
  if (above > 0) return -above * MAX_SPEED;
  return below > 0 ? below * MAX_SPEED : 0;
}

export function startAutoScroll(
  scroller: HTMLElement,
  getPointerY: () => number | null,
  onScroll: () => void,
): () => void {
  let lastTop = scroller.scrollTop;
  let lastTime = performance.now();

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
