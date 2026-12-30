import {
  useCallback,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type RefCallback,
} from 'react';
import { openFiles } from '../../actions/shareActions';
import type { ExplorerRow } from '../../model/library';
import { dropFolderId } from '../../model/moving';
import { useExplorerDragStore } from '../../state/explorerDragStore';
import { useLibraryStore } from '../../state/libraryStore';
import { currentRoot } from '../../state/placeStore';
import { createFolderOpener } from './createFolderOpener';

export function useFileDrop(findRow: (y: number) => ExplorerRow | null) {
  const [folderOpener] = useState(createFolderOpener);
  const dropRef = useCallback<RefCallback<HTMLElement>>(
    (node) => {
      if (!node) return;
      return folderOpener.stop;
    },
    [folderOpener],
  );

  const end = () => {
    folderOpener.stop();
    useExplorerDragStore.setState({ fileTarget: null });
  };

  return {
    dropRef,
    handlers: {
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
        if (!(relatedTarget instanceof Node && currentTarget.contains(relatedTarget))) end();
      },
      onDrop: (event: DragEvent) => {
        if (!carriesFiles(event.nativeEvent)) return;
        event.preventDefault();
        end();
        const folderId = dropFolderId(findRow(event.clientY), currentRoot());
        void openFiles([...event.dataTransfer.files], folderId, { includePdfs: true });
      },
    },
  };
}

function createWindowFileDrop() {
  let isOverWindow = false;
  let listenersController: AbortController | null = null;
  const subscribers = new Set<() => void>();

  const setOver = (next: boolean) => {
    if (isOverWindow === next) return;
    isOverWindow = next;
    for (const notify of subscribers) notify();
  };

  const attach = () => {
    const controller = new AbortController();
    const { signal } = controller;

    const handleDragOver = (event: globalThis.DragEvent) => {
      if (!carriesFiles(event)) return;
      if (event.defaultPrevented) {
        setOver(false);
        return;
      }
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      setOver(useLibraryStore.getState().status === 'ready');
    };

    const handleDrop = (event: globalThis.DragEvent) => {
      setOver(false);
      if (event.defaultPrevented || !carriesFiles(event)) return;
      event.preventDefault();
      if (useLibraryStore.getState().status !== 'ready') return;
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length > 0) void openFiles(files);
    };

    const handleDragLeave = (event: globalThis.DragEvent) => {
      if (event.relatedTarget === null) setOver(false);
    };

    const clear = () => setOver(false);

    window.addEventListener('dragover', handleDragOver, { signal });
    window.addEventListener('drop', handleDrop, { signal });
    window.addEventListener('dragleave', handleDragLeave, { signal });
    window.addEventListener('dragend', clear, { signal });
    window.addEventListener('blur', clear, { signal });
    return controller;
  };

  return {
    getSnapshot: () => isOverWindow,
    subscribe: (notify: () => void) => {
      const wasEmpty = subscribers.size === 0;
      subscribers.add(notify);
      if (wasEmpty) listenersController = attach();
      return () => {
        subscribers.delete(notify);
        if (subscribers.size === 0) {
          listenersController?.abort();
          listenersController = null;
          isOverWindow = false;
        }
      };
    },
  };
}

export function useWindowFileDrop(): boolean {
  const [store] = useState(createWindowFileDrop);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, () => false);
}

function carriesFiles({ dataTransfer }: globalThis.DragEvent): boolean {
  return dataTransfer?.types.includes('Files') ?? false;
}
