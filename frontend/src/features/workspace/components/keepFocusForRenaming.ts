import { useUiStore } from '../state/uiStore';

/**
 * For the `onCloseAutoFocus` of menus and palettes. They return focus to where it was when they
 * close, which would take it away from the name field that "Rename" just opened.
 */
export function keepFocusForRenaming(event: Event): void {
  if (useUiStore.getState().renaming) event.preventDefault();
}
