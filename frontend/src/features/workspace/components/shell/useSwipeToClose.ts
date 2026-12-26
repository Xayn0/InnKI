import { useEffect, type RefObject } from 'react';

interface SwipeToCloseOptions {
  side: 'left' | 'right';
  enabled: boolean;
  onClose: () => void;
}

const SLOP_PX = 10;

const CLOSE_DISTANCE = 0.4;

const CLOSE_SPEED = 0.5;

export function useSwipeToClose(
  drawerRef: RefObject<HTMLElement | null>,
  { side, enabled, onClose }: SwipeToCloseOptions,
): void {
  useEffect(() => {
    const drawer = drawerRef.current;
    if (!drawer || !enabled) return;

    const outward = side === 'left' ? -1 : 1;
    const listeners = new AbortController();
    let swipe: Swipe | null = null;

    const start = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' || !event.isPrimary) return;
      if (
        event.target instanceof Element &&
        event.target.closest('input, textarea, [data-no-swipe]')
      ) {
        return;
      }
      swipe = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,

        startOffset: Math.abs(currentTranslation(drawer)),
        isTracking: false,
        offset: 0,
        speed: 0,
        lastX: event.clientX,
        lastTime: event.timeStamp,
      };
    };

    const move = (event: PointerEvent) => {
      if (event.pointerId !== swipe?.pointerId) return;
      const distance = (event.clientX - swipe.startX) * outward;
      if (!swipe.isTracking) {
        if (Math.abs(event.clientY - swipe.startY) > SLOP_PX) swipe = null;
        if (!swipe || distance < SLOP_PX) return;
        swipe.isTracking = true;
        drawer.setPointerCapture(event.pointerId);
        drawer.style.transition = 'none';
      }
      swipe.offset = Math.max(0, swipe.startOffset + distance - SLOP_PX);
      const elapsed = Math.max(1, event.timeStamp - swipe.lastTime);
      swipe.speed = ((event.clientX - swipe.lastX) * outward) / elapsed;
      swipe.lastX = event.clientX;
      swipe.lastTime = event.timeStamp;
      drawer.style.translate = `${swipe.offset * outward}px 0`;
    };

    const end = (event: PointerEvent) => {
      if (event.pointerId !== swipe?.pointerId) return;
      const { isTracking, offset, speed } = swipe;
      swipe = null;
      if (!isTracking) return;

      drawer.style.transition = '';
      drawer.style.translate = '';
      const isFarEnough = offset > drawer.offsetWidth * CLOSE_DISTANCE;
      if (event.type === 'pointerup' && (isFarEnough || speed > CLOSE_SPEED)) onClose();
    };

    const { signal } = listeners;
    drawer.addEventListener('pointerdown', start, { signal });
    drawer.addEventListener('pointermove', move, { signal });
    drawer.addEventListener('pointerup', end, { signal });
    drawer.addEventListener('pointercancel', end, { signal });
    return () => listeners.abort();
  }, [drawerRef, side, enabled, onClose]);
}

interface Swipe {
  pointerId: number;
  startX: number;
  startY: number;
  startOffset: number;
  isTracking: boolean;

  offset: number;

  speed: number;
  lastX: number;
  lastTime: number;
}

function currentTranslation(element: HTMLElement): number {
  return element.getBoundingClientRect().left - element.offsetLeft;
}
