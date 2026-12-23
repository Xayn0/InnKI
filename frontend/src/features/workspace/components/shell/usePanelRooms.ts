import { useEffect, useMemo, useState } from 'react';
import {
  DRAWER_WIDTH,
  selectIsPanelOpen,
  useIsCompactScreen,
  useIsPhoneScreen,
  usePanelStore,
} from '../../state/panelStore';
import type { PanelRooms } from './panelRoomContext';

/** How long a panel slides; the same as `--panel-slide` in styles/globals.css. */
export const PANEL_SLIDE_MS = 220;

/** Works out what the side panels take from the editors, now and once they have arrived. */
export function usePanelRooms(): PanelRooms {
  const isCompact = useIsCompactScreen();
  const isPhone = useIsPhoneScreen();
  const widths = usePanelStore((s) => s.widths);
  const isSidebarOpen = usePanelStore(selectIsPanelOpen('sidebar', isCompact));
  const isAssistantOpen = usePanelStore(selectIsPanelOpen('assistant', isCompact));

  // As a drawer, the sidebar just covers the canvas. The assistant does so only on phones: elsewhere
  // people keep writing beside it, and it places its answers in the visible part of the canvas.
  const takesLeft = isSidebarOpen && !isCompact;
  const takesRight = isAssistantOpen && !isPhone;
  const hasArrivedLeft = useHasArrived(takesLeft);
  const hasArrivedRight = useHasArrived(takesRight);

  const left = takesLeft ? widths.sidebar : 0;
  const right = takesRight ? (isCompact ? DRAWER_WIDTH : widths.assistant) : 0;
  const settledLeft = hasArrivedLeft ? left : 0;
  const settledRight = hasArrivedRight ? right : 0;
  return useMemo(
    () => ({ target: { left, right }, settled: { left: settledLeft, right: settledRight } }),
    [left, right, settledLeft, settledRight],
  );
}

/** Becomes true when an opened panel has slid in, and false as soon as it starts to close. */
function useHasArrived(isOpen: boolean): boolean {
  const [hasArrived, setHasArrived] = useState(isOpen);
  if (hasArrived && !isOpen) setHasArrived(false);
  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => setHasArrived(true), PANEL_SLIDE_MS);
    return () => clearTimeout(timer);
  }, [isOpen]);
  return isOpen && hasArrived;
}
