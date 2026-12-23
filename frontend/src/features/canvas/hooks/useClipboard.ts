import { useEffect, type RefObject } from 'react';
import { PersistenceError } from '@/services/persistence';
import { toast } from '@/shared/ui';
import { copySelection, pasteElements, pasteImage, readElements } from '../state/clipboard';
import { receivesKeyboard } from '../state/keyboardFocus';
import { deleteSelection } from '../state/selectionActions';
import { pasteText } from '../text/placeText';
import type { CanvasContextValue } from './canvasContext';

/** Copy, cut and paste for canvas elements, and pasting images such as screenshots, and text. */
export function useClipboard(
  rootRef: RefObject<HTMLElement | null>,
  { store, view, camera }: CanvasContextValue,
): void {
  useEffect(() => {
    const listeners = new AbortController();
    const { signal } = listeners;
    const isForThisCanvas = (event: ClipboardEvent) =>
      rootRef.current !== null && receivesKeyboard(rootRef.current, event.target);

    const onCopy = (event: ClipboardEvent) => {
      if (!event.clipboardData || !isForThisCanvas(event)) return;
      // Text the user marked elsewhere on the page, e.g. in the chat, takes precedence.
      if (document.getSelection()?.isCollapsed === false) return;
      if (!copySelection(store, event.clipboardData)) return;
      event.preventDefault();
      if (event.type === 'cut') deleteSelection(store);
    };

    const onPaste = (event: ClipboardEvent) => {
      if (!event.clipboardData || !isForThisCanvas(event)) return;
      const elements = readElements(event.clipboardData);
      const files = [...event.clipboardData.files];
      const image = files.find((file) => file.type.startsWith('image/'));
      // With a file, the text is only its name.
      const text = files.length === 0 ? readText(event.clipboardData) : '';
      if (elements.length > 0) {
        event.preventDefault();
        pasteElements(store, view, elements);
      } else if (image) {
        event.preventDefault();
        pasteImage(store, view, image).catch((error: unknown) => {
          console.error('Pasting an image failed', error);
          toast.error('The image could not be added', {
            description: error instanceof PersistenceError ? error.message : 'Please try again.',
          });
        });
      } else if (text) {
        event.preventDefault();
        pasteText({ store, view, camera }, text);
      }
    };

    document.addEventListener('copy', onCopy, { signal });
    document.addEventListener('cut', onCopy, { signal });
    document.addEventListener('paste', onPaste, { signal });
    return () => listeners.abort();
  }, [rootRef, store, view, camera]);
}

/** Without the line endings of Windows and blank space at the end. */
function readText(clipboard: DataTransfer): string {
  return clipboard.getData('text/plain').replaceAll('\r\n', '\n').trimEnd();
}
