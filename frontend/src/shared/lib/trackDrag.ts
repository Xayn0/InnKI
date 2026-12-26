import type { Point } from '@/features/canvas/model/types';

interface DragOptions {
  slop: number;

  holdMs: number;

  surface: HTMLElement;
  onStart: () => void;
  onMove: (pointer: Point) => void;

  onEnd: (outcome: 'dropped' | 'cancelled') => void;
}

export function trackDrag(press: PointerEvent, options: DragOptions): void {
  const { pointerId, pointerType, clientX: startX, clientY: startY, target } = press;
  const { slop, holdMs, surface, onStart, onMove, onEnd } = options;

  let phase: 'pressed' | 'taking-over' | 'dragging' = 'pressed';
  let isHeld = holdMs === 0;
  const holdTimer = setTimeout(() => (isHeld = true), holdMs);
  const listeners = new AbortController();

  const stop = (outcome: 'dropped' | 'cancelled') => {
    clearTimeout(holdTimer);
    listeners.abort();
    if (phase === 'dragging') onEnd(outcome);
  };

  const start = () => {
    phase = 'taking-over';
    target?.dispatchEvent(
      new PointerEvent('pointercancel', { pointerId, pointerType, bubbles: true }),
    );
    phase = 'dragging';

    if (pointerType !== 'touch') surface.setPointerCapture(pointerId);
    onStart();
  };

  const listen = <K extends keyof WindowEventMap>(
    type: K,
    handle: (event: WindowEventMap[K]) => void,
  ) => window.addEventListener(type, handle, { signal: listeners.signal, capture: true });

  listen('pointermove', (event) => {
    if (event.pointerId !== pointerId) return;

    if (event.buttons === 0) return stop('cancelled');
    if (phase === 'pressed') {
      if (Math.hypot(event.clientX - startX, event.clientY - startY) < slop) return;
      if (!isHeld) return stop('cancelled');
      start();
    }
    onMove({ x: event.clientX, y: event.clientY });
  });
  listen('pointerup', (event) => {
    if (event.pointerId !== pointerId) return;
    if (phase === 'dragging') ignoreNextClick();
    stop('dropped');
  });
  listen('pointercancel', (event) => {
    if (event.pointerId === pointerId && phase !== 'taking-over') stop('cancelled');
  });
  listen('keydown', (event) => {
    if (phase !== 'dragging') return;

    event.stopPropagation();
    if (event.key !== 'Escape') return;
    event.preventDefault();
    window.addEventListener('pointerup', ignoreNextClick, { capture: true, once: true });
    stop('cancelled');
  });
  listen('contextmenu', (event) => {
    if (phase !== 'dragging') return;
    event.preventDefault();
    event.stopPropagation();
  });

  listen('selectstart', (event) => event.preventDefault());

  target?.addEventListener(
    'touchmove',
    (event) => {
      if (isHeld && event.cancelable) event.preventDefault();
    },
    { signal: listeners.signal, passive: false },
  );
}

function ignoreNextClick(): void {
  const ignore = (event: MouseEvent) => event.stopPropagation();
  window.addEventListener('click', ignore, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', ignore, { capture: true }));
}
