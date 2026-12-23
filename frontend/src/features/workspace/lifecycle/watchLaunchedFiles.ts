/**
 * Consumes `.innki` files handed to the installed PWA by the operating system (`file_handlers` in
 * `pwa.config.ts`). Waits until the workspace library is ready before opening them.
 */
import { openFiles } from '../actions/shareActions';
import { useLibraryStore } from '../state/libraryStore';

interface LaunchFileHandle {
  getFile(): Promise<File>;
}

interface LaunchParams {
  readonly files?: readonly LaunchFileHandle[];
}

interface LaunchQueue {
  setConsumer(consumer: (params: LaunchParams) => void): void;
}

declare global {
  interface Window {
    launchQueue?: LaunchQueue;
  }
}

/** Registers the PWA file-launch consumer when the browser supports the File Handling API. */
export function watchLaunchedFiles(): void {
  window.launchQueue?.setConsumer((params) => {
    const handles = params.files ?? [];
    if (handles.length === 0) return;
    void openLaunched(handles);
  });
}

async function openLaunched(handles: readonly LaunchFileHandle[]): Promise<void> {
  const ready = await waitUntilLibraryReady();
  if (!ready) return;
  const files: File[] = [];
  for (const handle of handles) {
    try {
      files.push(await handle.getFile());
    } catch (error) {
      console.error('Could not read a launched file', error);
    }
  }
  if (files.length > 0) await openFiles(files, null);
}

function waitUntilLibraryReady(): Promise<boolean> {
  const current = useLibraryStore.getState().status;
  if (current !== 'loading') return Promise.resolve(current === 'ready');
  return new Promise((resolve) => {
    const unsubscribe = useLibraryStore.subscribe((state) => {
      if (state.status === 'loading') return;
      unsubscribe();
      resolve(state.status === 'ready');
    });
  });
}
