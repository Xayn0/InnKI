import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { StoreApi } from 'zustand';
import type { Point } from '@/features/canvas/model/types';

interface DragLabelProps {
  store: Pick<StoreApi<{ drag: { pointer: Point } | null }>, 'getState' | 'subscribe'>;
  children: ReactNode;
}

export function DragLabel({ store, children }: DragLabelProps) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const follow = () => {
      const pointer = store.getState().drag?.pointer;
      const label = ref.current;
      if (!pointer || !label) return;
      const x = Math.min(pointer.x + 12, window.innerWidth - label.offsetWidth - 8);

      const y = pointer.y > 56 ? pointer.y - 44 : pointer.y + 24;
      label.style.translate = `${x}px ${y}px`;
    };
    follow();
    return store.subscribe(follow);
  }, [store]);

  return createPortal(
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none fixed top-0 left-0 z-50 flex max-w-72 items-center gap-1.5 rounded-md bg-surface-raised px-3 py-1.5 text-sm whitespace-nowrap text-fg shadow-popover"
    >
      {children}
    </div>,
    document.body,
  );
}
