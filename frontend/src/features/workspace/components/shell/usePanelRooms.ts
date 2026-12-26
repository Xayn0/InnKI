import { useEffect, useMemo, useState } from 'react';
import {
  DRAWER_WIDTH,
  selectIsPanelOpen,
  useIsCompactScreen,
  useIsPhoneScreen,
  usePanelStore,
} from '../../state/panelStore';
import type { PanelRooms } from './panelRoomContext';

export const PANEL_SLIDE_MS = 220;

export function usePanelRooms(): PanelRooms {
  const isCompact = useIsCompactScreen();
  const isPhone = useIsPhoneScreen();
  const widths = usePanelStore((s) => s.widths);
  const isSidebarOpen = usePanelStore(selectIsPanelOpen('sidebar', isCompact));
  const isAssistantOpen = usePanelStore(selectIsPanelOpen('assistant', isCompact));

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
