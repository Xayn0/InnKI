/**
 * One of the two panels beside the editor. Wide screens dock it, with a divider to resize it.
 * Narrow ones show it as a drawer that slides over the canvas and can be swiped away.
 *
 * Both forms are the same element, so rotating a tablet keeps the panel's content as it is.
 */
import { useCallback, useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { cn } from '@/shared/lib/cn';
import {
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

  return (
    <aside
      ref={ref}
      aria-label={label}
      tabIndex={-1}
      inert={!isOpen}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && isDrawer && !event.defaultPrevented) close();
      }}
      style={isDrawer ? undefined : { width }}
      className={cn(
        'shrink-0 outline-none',
        side === 'left' ? 'pl-[env(safe-area-inset-left)]' : 'pr-[env(safe-area-inset-right)]',
        isDrawer
          ? [
              'fixed inset-y-0 z-40 w-88 max-w-[calc(100vw-3rem)]',
              // Vertical swipes scroll; horizontal ones reach useSwipeToClose. Scroll areas do not
              // inherit the setting.
              'touch-pan-y [&_.overflow-y-auto]:touch-pan-y',
              'duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:duration-0',
              side === 'left' ? 'left-0' : 'right-0',
              // Hidden only after it slid out, but visible at once when it opens, to take the focus.
              isOpen
                ? 'shadow-popover transition-[translate]'
                : [
                    'invisible transition-[translate,visibility]',
                    side === 'left' ? '-translate-x-full' : 'translate-x-full',
                  ],
            ]
          : ['relative', side === 'left' ? 'border-r' : 'border-l', 'border-border'],
        !isDrawer && !isOpen && 'hidden',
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
