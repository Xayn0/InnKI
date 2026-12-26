import { useUiStore } from '../state/uiStore';

export function keepFocusForRenaming(event: Event): void {
  if (useUiStore.getState().renaming) event.preventDefault();
}
