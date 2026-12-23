import { Folder, House } from 'lucide-react';
import { moveItems } from '../../actions/moveItems';
import { folderPath, type LibraryItem } from '../../model/library';
import { checkMove, describeItems } from '../../model/moving';
import { useLibraryStore } from '../../state/libraryStore';
import { Palette, PaletteItem } from './Palette';

interface MoveDialogProps {
  items: LibraryItem[];
  onClose: () => void;
}

/** Picks the folder that items move to. Places where they cannot go are left out. */
export function MoveDialog({ items, onClose }: MoveDialogProps) {
  const folders = useLibraryStore((s) => s.folders);
  const isPossible = (folderId: string | null) =>
    checkMove(items, folderId, folders).type === 'allowed';
  const targets = folders
    .filter(({ id }) => isPossible(id))
    .map(({ id }) => ({ id, path: folderPath(folders, id).join(' / ') }))
    .sort((a, b) => a.path.localeCompare(b.path));

  const moveTo = (folderId: string | null) => {
    onClose();
    void moveItems(items, folderId);
  };

  return (
    <Palette
      title={`Move ${describeItems(items)}`}
      placeholder={`Move ${describeItems(items)} to…`}
      emptyText={
        folders.length === 0 ? 'Create a folder first, then move this into it.' : 'No such folder.'
      }
      onClose={onClose}
    >
      {isPossible(null) && (
        <PaletteItem
          id="top-level"
          searchText="Top level"
          icon={<House />}
          onSelect={() => moveTo(null)}
        >
          Top level
        </PaletteItem>
      )}
      {targets.map(({ id, path }) => (
        <PaletteItem
          key={id}
          id={id}
          searchText={path}
          icon={<Folder />}
          onSelect={() => moveTo(id)}
        >
          {path}
        </PaletteItem>
      ))}
    </Palette>
  );
}
