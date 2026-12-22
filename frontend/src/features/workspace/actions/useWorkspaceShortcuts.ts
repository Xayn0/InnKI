import { useEffect } from 'react';
import { isTyping, matchesShortcut } from '@/shared/lib/shortcut';
import { useLibraryStore } from '../state/libraryStore';
import { isActionAvailable, WORKSPACE_ACTIONS } from './workspaceActions';

/** Runs workspace actions on their shortcuts, wherever the focus is. Mount once. */
export function useWorkspaceShortcuts(): void {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const action = WORKSPACE_ACTIONS.find(
        ({ shortcut }) => shortcut !== undefined && matchesShortcut(event, shortcut),
      );
      // Option+letter types a character on a Mac, so text fields keep those keys.
      if (!action || (event.altKey && isTyping(event))) return;

      // Even an unavailable action keeps the browser from printing or bookmarking instead.
      event.preventDefault();
      const isReady = useLibraryStore.getState().status === 'ready';
      if (isReady && !event.repeat && isActionAvailable(action)) action.run();
    };
    // Capturing runs before the canvas and dialogs, which skip events that are already handled.
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, []);
}
