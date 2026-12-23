import type { ExplorerRow } from '../../model/library';
import { usePanelStore } from '../../state/panelStore';

/** Long enough that dragging across a folder does not open it. */
const OPEN_DELAY_MS = 600;

/** Opens a closed folder once something is held over it for a moment, to reach what is inside. */
export function createFolderOpener() {
  let hoveredId: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const hover = (row: ExplorerRow | null) => {
    const folderId = row?.expanded === false ? row.item.id : null;
    if (folderId === hoveredId) return;
    hoveredId = folderId;
    clearTimeout(timer);
    if (folderId === null) return;
    timer = setTimeout(
      () => usePanelStore.getState().setFolderExpanded(folderId, true),
      OPEN_DELAY_MS,
    );
  };
  return { hover, stop: () => hover(null) };
}
