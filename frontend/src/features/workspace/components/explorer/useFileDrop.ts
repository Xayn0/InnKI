import { useEffect, useState, type DragEvent } from 'react';
import { uploadPdfs } from '../../actions/libraryActions';
import type { ExplorerRow } from '../../model/library';
import { dropFolderId } from '../../model/moving';
import { useExplorerDragStore } from '../../state/explorerDragStore';
import { createFolderOpener } from './createFolderOpener';

/**
 * Lets the user drop PDFs from the desktop on a folder. Spread the result on the scroll area.
 * `findRow` returns the row at a height in the window.
 */
export function useFileDrop(findRow: (y: number) => ExplorerRow | null) {
  const [folderOpener] = useState(createFolderOpener);
  useEffect(() => folderOpener.stop, [folderOpener]);
  useIgnoredFileDrops();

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
      const folderId = dropFolderId(row);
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
      void uploadPdfs([...event.dataTransfer.files], dropFolderId(findRow(event.clientY)));
    },
  };
}

/** Browsers leave the app to show a file that is dropped anywhere else, which happens by accident. */
function useIgnoredFileDrops(): void {
  useEffect(() => {
    const listeners = new AbortController();
    const ignore = (event: globalThis.DragEvent) => {
      if (event.defaultPrevented || !carriesFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', ignore, { signal: listeners.signal });
    window.addEventListener('drop', ignore, { signal: listeners.signal });
    return () => listeners.abort();
  }, []);
}

function carriesFiles({ dataTransfer }: globalThis.DragEvent): boolean {
  return dataTransfer?.types.includes('Files') ?? false;
}
