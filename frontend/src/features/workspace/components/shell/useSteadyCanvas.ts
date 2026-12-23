import { useLayoutEffect, useRef, type RefObject } from 'react';
import { centerShift, type PanelRoom } from '../../model/panelRoom';

/**
 * Keeps what is on a canvas where it is on the screen when the canvas gives room to a side panel or
 * takes it back: a drawing stays under the pen, and a PDF page in the middle of the free part.
 *
 * A canvas measures from its left edge, so its content has to be scrolled by as much as that edge
 * moved. A wheel event does that without the canvas having to know about panels.
 */
export function useSteadyCanvas(
  paneRef: RefObject<HTMLElement | null>,
  { left, right }: PanelRoom,
  isPdf: boolean,
): void {
  const before = useRef<PanelRoom>({ left, right });
  useLayoutEffect(() => {
    const edgeMoved = left - before.current.left;
    const centerMoved = centerShift({ left, right }) - centerShift(before.current);
    before.current = { left, right };
    const deltaX = isPdf ? edgeMoved - centerMoved : edgeMoved;
    if (deltaX === 0) return;
    const canvas = paneRef.current?.querySelector('[role=application]');
    canvas?.dispatchEvent(new WheelEvent('wheel', { deltaX, cancelable: true }));
  }, [paneRef, left, right, isPdf]);
}
