import type { Point } from '../../model/types';

export type WheelAction = { kind: 'pan'; delta: Point } | { kind: 'zoom'; factor: number };

type WheelInput = Pick<
  WheelEvent,
  'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey' | 'metaKey' | 'shiftKey'
>;

const LINE_PX = 20;
const PAGE_PX = 600;

const ZOOM_DIVISOR = 100;
const MAX_ZOOM_DELTA = 20;

export function interpretWheel(event: WheelInput): WheelAction {
  const unit = event.deltaMode === 1 ? LINE_PX : event.deltaMode === 2 ? PAGE_PX : 1;
  const x = event.deltaX * unit;
  const y = event.deltaY * unit;
  if (event.ctrlKey || event.metaKey) {
    const capped = Math.max(-MAX_ZOOM_DELTA, Math.min(MAX_ZOOM_DELTA, y));
    return { kind: 'zoom', factor: Math.exp(-capped / ZOOM_DIVISOR) };
  }

  if (event.shiftKey && x === 0) return { kind: 'pan', delta: { x: -y, y: 0 } };
  return { kind: 'pan', delta: { x: -x, y: -y } };
}
