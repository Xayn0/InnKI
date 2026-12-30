import { useCallback, useRef, type RefCallback } from 'react';
import { EDGE_MOVED } from '@/features/canvas';
import { centerShift, type PanelRoom } from '../../model/panelRoom';

export function useSteadyCanvas(
  { left, right }: PanelRoom,
  isPdf: boolean,
): RefCallback<HTMLElement> {
  const before = useRef<PanelRoom>({ left, right });
  return useCallback(
    (pane) => {
      if (!pane) return;
      const edgeMoved = left - before.current.left;
      const centerMoved = centerShift({ left, right }) - centerShift(before.current);
      before.current = { left, right };
      const detail = isPdf ? edgeMoved - centerMoved : edgeMoved;
      if (detail === 0) return;
      const canvas = pane.querySelector('[role=application]');
      canvas?.dispatchEvent(new CustomEvent(EDGE_MOVED, { detail, bubbles: true }));
    },
    [left, right, isPdf],
  );
}
