import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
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

function createArrival(initialOpen: boolean) {
  let arrived = initialOpen;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<() => void>();

  const clearTimer = () => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
  };

  return {
    getSnapshot: (isOpen: boolean) => isOpen && arrived,
    subscribe: (isOpen: boolean, listener: () => void) => {
      listeners.add(listener);
      if (!isOpen) {
        arrived = false;
        clearTimer();
      } else if (!arrived && timer === null) {
        timer = setTimeout(() => {
          timer = null;
          arrived = true;
          for (const notify of listeners) notify();
        }, PANEL_SLIDE_MS);
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) clearTimer();
      };
    },
  };
}

function useHasArrived(isOpen: boolean): boolean {
  const [arrival] = useState(() => createArrival(isOpen));
  const subscribe = useCallback(
    (listener: () => void) => arrival.subscribe(isOpen, listener),
    [arrival, isOpen],
  );
  const getSnapshot = useCallback(() => arrival.getSnapshot(isOpen), [arrival, isOpen]);
  return useSyncExternalStore(subscribe, getSnapshot, () => isOpen);
}
