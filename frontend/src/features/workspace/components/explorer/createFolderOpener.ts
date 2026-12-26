import type { ExplorerRow } from '../../model/library';
import { usePanelStore } from '../../state/panelStore';

const OPEN_DELAY_MS = 600;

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
