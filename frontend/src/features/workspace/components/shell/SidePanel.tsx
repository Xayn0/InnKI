import { useCallback, type ReactNode, type RefCallback } from 'react';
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
import { attachSwipeToClose } from './useSwipeToClose';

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

  const close = useCallback(() => setPanelOpen(panel, false), [setPanelOpen, panel]);
  const isActiveDrawer = isDrawer && isOpen;
  const panelRef = useCallback<RefCallback<HTMLElement>>(
    (drawer) => {
      if (!drawer || !isActiveDrawer) return;
      const stopSwipe = attachSwipeToClose(drawer, { side, onClose: close });

      const previous = document.activeElement;
      drawer.focus({ preventScroll: true });

      const handleKeyDown = (event: KeyboardEvent) => {
        const { target } = event;
        const isMeant =
          target === document.body || (target instanceof Node && drawer.contains(target));
        if (event.key !== 'Escape' || event.defaultPrevented || !isMeant) return;

        event.preventDefault();
        close();
      };
      document.addEventListener('keydown', handleKeyDown);

      return () => {
        stopSwipe();
        document.removeEventListener('keydown', handleKeyDown);
        const { activeElement } = document;
        const wasInside = activeElement === document.body || drawer.contains(activeElement);
        if (wasInside && previous instanceof HTMLElement) previous.focus({ preventScroll: true });
      };
    },
    [isActiveDrawer, side, close],
  );

  return (
    <aside
      ref={panelRef}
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
