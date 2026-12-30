import { useCallback, type RefCallback } from 'react';
import { isTyping, matchesShortcut } from '@/shared/lib/shortcut';
import { useLibraryStore } from '../state/libraryStore';
import { isActionAvailable, WORKSPACE_ACTIONS } from './workspaceActions';

export function useWorkspaceShortcuts(): RefCallback<HTMLElement> {
  return useCallback((node) => {
    if (!node) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const action = WORKSPACE_ACTIONS.find(
        ({ shortcut, shortcutAlias }) =>
          (shortcut !== undefined && matchesShortcut(event, shortcut)) ||
          (shortcutAlias !== undefined && matchesShortcut(event, shortcutAlias)),
      );

      const typesCharacter = event.altKey && !event.ctrlKey && !event.metaKey;
      if (!action || (typesCharacter && isTyping(event))) return;

      event.preventDefault();
      const isReady = useLibraryStore.getState().status === 'ready';
      if (isReady && !event.repeat && isActionAvailable(action)) action.run();
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, []);
}
