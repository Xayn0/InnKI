import type { ExplorerRow } from '../../model/library';
import { subtreeSpan } from '../../model/rowGeometry';
import { selectDropFolderId, useExplorerDragStore } from '../../state/explorerDragStore';

/**
 * Outlines the folder that would take what is being dropped, together with what it shows inside. For
 * the first level of the notebook that is the whole explorer.
 */
export function DropZone({ rows }: { rows: ExplorerRow[] }) {
  const folderId = useExplorerDragStore(selectDropFolderId);
  if (folderId === undefined) return null;
  const span = folderId === null ? null : subtreeSpan(rows, folderId);
  const height = span && span.last - span.first + 1;
  return (
    <div
      aria-hidden
      data-drop-zone={span ? folderId : 'top-level'}
      style={
        span
          ? {
              top: `calc(var(--row-height) * ${span.first})`,
              height: `calc(var(--row-height) * ${height})`,
            }
          : { top: 0, bottom: 0 }
      }
      className="pointer-events-none absolute inset-x-2 rounded-md bg-accent-soft ring-[1.5px] ring-accent ring-inset"
    />
  );
}
