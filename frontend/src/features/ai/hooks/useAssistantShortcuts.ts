import { useEffect } from 'react';
import { matchesShortcut } from '@/shared/lib/shortcut';
import { acceptPending } from '../run/pendingChanges';
import { stopAssistant } from '../run/runAssistant';
import { getSession, isRunning } from '../state/assistantStore';

/** Open dialogs, menus and popovers use these keys themselves. */
const OVERLAYS = '[role="dialog"], [role="menu"], [role="listbox"]';

/**
 * Mod+Enter accepts all pending changes and Escape stops a run, wherever the focus is. The keys
 * keep their usual meaning when there is nothing to accept or stop.
 */
export function useAssistantShortcuts(documentId: string | null): void {
  useEffect(() => {
    if (documentId === null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isInOverlay(event.target)) return;
      if (event.key === 'Escape' && isRunning(documentId)) {
        stopAssistant(documentId);
      } else if (matchesShortcut(event, 'Mod+Enter') && getSession(documentId).pending.length > 0) {
        void acceptPending(documentId);
      } else {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
    // Capturing runs before the canvas, where Escape would clear the selection instead.
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [documentId]);
}

function isInOverlay(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(OVERLAYS) !== null;
}
