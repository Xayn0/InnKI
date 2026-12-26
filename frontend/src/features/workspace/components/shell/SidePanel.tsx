import { useCallback, useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { cn } from '@/shared/lib/cn';
import {
  DRAWER_WIDTH,
  PANEL_LIMITS,
  selectIsPanelOpen,
  useIsCompactScreen,
  usePanelStore,
  type PanelName,
} from '../../state/panelStore';
import { ResizeHandle } from './ResizeHandle';
import { useSwipeToClose } from './useSwipeToClose';

interface SidePanelProps {
  panel: PanelName;
  side: 'left' | 'right';
  label: string;
  children: ReactNode;
}

export function SidePanel({ panel, side, label, children }: SidePanelProps) {
  const isDrawer = useIsCompactScreen();
  const isOpen = usePanelStore(selectIsPanelOpen(panel, isDrawer));
  const width = usePanelStore((s) => s.widths[panel]);
  const setWidth = usePanelStore((s) => s.setWidth);
  const setPanelOpen = usePanelStore((s) => s.setPanelOpen);

  const ref = useRef<HTMLElement>(null);
  const close = useCallback(() => setPanelOpen(panel, false), [setPanelOpen, panel]);
  useSwipeToClose(ref, { side, enabled: isDrawer && isOpen, onClose: close });
  useDrawerFocus(ref, isDrawer && isOpen);
  useCloseOnEscape(ref, { enabled: isDrawer && isOpen, onClose: close });

  return (
    <aside
      ref={ref}
      aria-label={label}
      tabIndex={-1}
      inert={!isOpen}
      style={{ width: isDrawer ? DRAWER_WIDTH : width }}
      className={cn(
        'absolute inset-y-0 z-40 border-border duration-(--panel-slide) ease-panel outline-none',
        side === 'left'
          ? 'left-0 pl-[env(safe-area-inset-left)]'
          : 'right-0 pr-[env(safe-area-inset-right)]',

        isOpen
          ? 'transition-[translate]'
          : [
              'invisible transition-[translate,visibility]',
              side === 'left' ? '-translate-x-full' : 'translate-x-full',
            ],
        isDrawer
          ? [
              'max-w-[calc(100vw-3rem)]',
              isOpen && 'shadow-popover',

              'touch-pan-y [&_.overflow-y-auto]:touch-pan-y',
            ]
          : side === 'left'
            ? 'border-r'
            : 'border-l',
      )}
    >
      {children}
      {!isDrawer && (
        <ResizeHandle
          label={`Resize ${label.toLowerCase()}`}
          value={width}
          limits={PANEL_LIMITS[panel]}
          unitsPerPixel={() => (side === 'left' ? 1 : -1)}
          onChange={(next) => setWidth(panel, next)}
          className={
            side === 'left'
              ? '-right-1 pointer-coarse:-right-2.5'
              : '-left-1 pointer-coarse:-left-2.5'
          }
        />
      )}
    </aside>
  );
}

function useDrawerFocus(ref: RefObject<HTMLElement | null>, isOpen: boolean): void {
  useEffect(() => {
    const drawer = ref.current;
    if (!drawer || !isOpen) return;
    const previous = document.activeElement;
    drawer.focus({ preventScroll: true });
    return () => {
      const { activeElement } = document;
      const wasInside = activeElement === document.body || drawer.contains(activeElement);
      if (wasInside && previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, [ref, isOpen]);
}

function useCloseOnEscape(
  ref: RefObject<HTMLElement | null>,
  { enabled, onClose }: { enabled: boolean; onClose: () => void },
): void {
  useEffect(() => {
    if (!enabled) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const { target } = event;
      const isMeant =
        target === document.body || (target instanceof Node && ref.current?.contains(target));
      if (event.key !== 'Escape' || event.defaultPrevented || !isMeant) return;

      event.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [ref, enabled, onClose]);
}
