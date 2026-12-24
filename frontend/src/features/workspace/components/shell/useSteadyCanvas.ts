import { useLayoutEffect, useRef, type RefObject } from 'react';
import { EDGE_MOVED } from '@/features/canvas';
import { centerShift, type PanelRoom } from '../../model/panelRoom';

/**
 * Keeps what is on a canvas where it is on the screen when the canvas gives room to a side panel or
 * takes it back: a drawing stays under the pen, and a PDF page in the middle of the free part.
 *
 * A canvas measures from its left edge, so it has to be told by how much that edge moved.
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
    const detail = isPdf ? edgeMoved - centerMoved : edgeMoved;
    if (detail === 0) return;
    const canvas = paneRef.current?.querySelector('[role=application]');
    canvas?.dispatchEvent(new CustomEvent(EDGE_MOVED, { detail, bubbles: true }));
  }, [paneRef, left, right, isPdf]);
}
