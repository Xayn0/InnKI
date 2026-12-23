import { Folder, House } from 'lucide-react';
import { subtreeIds } from '@/services/persistence';
import { moveItem } from '../../actions/libraryActions';
import { folderPath, type LibraryItem } from '../../model/library';
import { useLibraryStore } from '../../state/libraryStore';
import { Palette, PaletteItem } from './Palette';

interface MoveDialogProps {
  item: LibraryItem;
  onClose: () => void;
}

/** Picks the folder an item moves to. Places where it cannot go are left out. */
export function MoveDialog({ item, onClose }: MoveDialogProps) {
  const folders = useLibraryStore((s) => s.folders);
  const excluded = item.type === 'folder' ? subtreeIds(folders, item.id) : new Set<string>();
  const targets = folders
    .filter(({ id }) => id !== item.parentId && !excluded.has(id))
    .map(({ id }) => ({ id, path: folderPath(folders, id).join(' / ') }))
    .sort((a, b) => a.path.localeCompare(b.path));

  const moveTo = (folderId: string | null) => {
    onClose();
    void moveItem(item, folderId);
  };

  return (
    <Palette
      title={`Move “${item.name}”`}
      placeholder={`Move “${item.name}” to…`}
      emptyText={
        folders.length === 0 ? 'Create a folder first, then move this into it.' : 'No such folder.'
      }
      onClose={onClose}
    >
      {item.parentId !== null && (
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
