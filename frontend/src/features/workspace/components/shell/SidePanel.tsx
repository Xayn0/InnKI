/**
 * One of the two panels beside the editors. On wide screens it is docked, with a divider to resize it.
 * Narrow ones show it as a drawer that can be swiped away. Either way it slides in over the editors,
 * which keep clear of it by themselves (see usePanelRooms).
 *
 * Both forms are the same element, so rotating a tablet keeps the panel's content as it is.
 */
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
        // Hidden only after it slid out, but visible at once when it opens, to take the focus.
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
              // Vertical swipes scroll; horizontal ones reach useSwipeToClose. Scroll areas do not
              // inherit the setting.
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

/** Moves focus into an opened drawer, and back to where it was once the drawer closes. */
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

/**
 * Escape closes the drawer while the focus is in it, or nowhere: after a dialog closed, the focus is
 * often lost. On the canvas beside the drawer, Escape keeps its own meaning.
 */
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
      // The canvas listens on the window, so it gets the key later and leaves it alone.
      event.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [ref, enabled, onClose]);
}
