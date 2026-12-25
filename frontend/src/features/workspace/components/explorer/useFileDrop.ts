import { useEffect, useState, type DragEvent } from 'react';
import { openFiles } from '../../actions/shareActions';
import type { ExplorerRow } from '../../model/library';
import { dropFolderId } from '../../model/moving';
import { useExplorerDragStore } from '../../state/explorerDragStore';
import { currentRoot } from '../../state/placeStore';
import { createFolderOpener } from './createFolderOpener';

/**
 * Lets the user drop `.innki` files, downloads and PDFs from the desktop onto a folder in the
 * explorer. Spread the result on the scroll area. `findRow` returns the row at a window y-position.
 */
export function useFileDrop(findRow: (y: number) => ExplorerRow | null) {
  const [folderOpener] = useState(createFolderOpener);
  useEffect(() => folderOpener.stop, [folderOpener]);

  const end = () => {
    folderOpener.stop();
    useExplorerDragStore.setState({ fileTarget: null });
  };

  return {
    onDragOver: (event: DragEvent) => {
      if (!carriesFiles(event.nativeEvent)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      const row = findRow(event.clientY);
      folderOpener.hover(row);
      const folderId = dropFolderId(row, currentRoot());
      const { fileTarget } = useExplorerDragStore.getState();
      if (fileTarget?.folderId !== folderId) {
        useExplorerDragStore.setState({ fileTarget: { folderId } });
      }
    },
    onDragLeave: ({ currentTarget, relatedTarget }: DragEvent) => {
      // Moving from one row to the next also leaves the first one.
      if (!(relatedTarget instanceof Node && currentTarget.contains(relatedTarget))) end();
    },
    onDrop: (event: DragEvent) => {
      if (!carriesFiles(event.nativeEvent)) return;
      event.preventDefault();
      end();
      const folderId = dropFolderId(findRow(event.clientY), currentRoot());
      void openFiles([...event.dataTransfer.files], folderId, { includePdfs: true });
    },
  };
}

/**
 * Lets the user drop a `.innki` file or old `.zip` download anywhere on the app window, and stops
 * accidental file drops from navigating away from InnKI. Returns true while dragging over the app
 * outside the explorer so a drop hint can be shown.
 */
export function useWindowFileDrop(isReady: boolean): boolean {
  const [isOverWindow, setIsOverWindow] = useState(false);

  useEffect(() => {
    const listeners = new AbortController();
    const { signal } = listeners;

    const handleDragOver = (event: globalThis.DragEvent) => {
      if (!carriesFiles(event)) return;
      if (event.defaultPrevented) {
        // The explorer is already showing its own folder DropZone.
        setIsOverWindow(false);
        return;
      }
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      setIsOverWindow(isReady);
    };

    const handleDrop = (event: globalThis.DragEvent) => {
      setIsOverWindow(false);
      if (event.defaultPrevented || !carriesFiles(event)) return;
      event.preventDefault();
      if (!isReady) return;
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length > 0) void openFiles(files);
    };

    const handleDragLeave = (event: globalThis.DragEvent) => {
      if (event.relatedTarget === null) setIsOverWindow(false);
    };

    const clear = () => setIsOverWindow(false);

    window.addEventListener('dragover', handleDragOver, { signal });
    window.addEventListener('drop', handleDrop, { signal });
    window.addEventListener('dragleave', handleDragLeave, { signal });
    window.addEventListener('dragend', clear, { signal });
    window.addEventListener('blur', clear, { signal });
    return () => listeners.abort();
  }, [isReady]);

  return isOverWindow;
}

function carriesFiles({ dataTransfer }: globalThis.DragEvent): boolean {
  return dataTransfer?.types.includes('Files') ?? false;
}
