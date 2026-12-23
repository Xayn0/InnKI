/**
 * Follows a pressed pointer from the first movement to its release. Built on pointer events, because
 * HTML drag and drop does not work with touch. Escape cancels.
 */
import type { Point } from '@/features/canvas/model/types';

interface DragOptions {
  /** Movement in pixels that turns the press into a drag. */
  slop: number;
  /** How long the pointer has to rest first. Moving earlier is a scroll and ends the press. */
  holdMs: number;
  /** Gets the events of a mouse or pen during the drag, and decides what the cursor looks like. */
  surface: HTMLElement;
  onStart: () => void;
  onMove: (pointer: Point) => void;
  /** Called once for every drag that started. */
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
    // As browsers do when they take a finger for scrolling: it tells everything else that waits for
    // this press, such as a long press or the swipe that closes a drawer, to give up.
    phase = 'taking-over';
    target?.dispatchEvent(
      new PointerEvent('pointercancel', { pointerId, pointerType, bubbles: true }),
    );
    phase = 'dragging';
    // A finger belongs to what it touched first anyway.
    if (pointerType !== 'touch') surface.setPointerCapture(pointerId);
    onStart();
  };

  const listen = <K extends keyof WindowEventMap>(
    type: K,
    handle: (event: WindowEventMap[K]) => void,
  ) => window.addEventListener(type, handle, { signal: listeners.signal, capture: true });

  listen('pointermove', (event) => {
    if (event.pointerId !== pointerId) return;
    // The button was released outside of the window.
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
    // Escape means this drag, not the selection or the drawer around it. Other keys, such as Delete,
    // would change what is being dragged.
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

  // Safari selects the text that the pointer passes, even from where nothing can be selected.
  listen('selectstart', (event) => event.preventDefault());

  // Once the finger has rested, the list must not scroll away under it.
  target?.addEventListener(
    'touchmove',
    (event) => {
      if (isHeld && event.cancelable) event.preventDefault();
    },
    { signal: listeners.signal, passive: false },
  );
}

/** Browsers send a click right after the release, but the end of a drag is not a click. */
function ignoreNextClick(): void {
  const ignore = (event: MouseEvent) => event.stopPropagation();
  window.addEventListener('click', ignore, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', ignore, { capture: true }));
}
