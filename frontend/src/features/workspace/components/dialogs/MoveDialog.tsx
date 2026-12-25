import { Folder, Notebook } from 'lucide-react';
import { moveItems } from '../../actions/moveItems';
import { folderPath, type LibraryItem } from '../../model/library';
import { checkMove, describeItems } from '../../model/moving';
import { useLibraryStore } from '../../state/libraryStore';
import { Palette, PaletteItem } from './Palette';

interface MoveDialogProps {
  items: LibraryItem[];
  onClose: () => void;
}

/** Picks the folder or notebook that items move to. Places where they cannot go are left out. */
export function MoveDialog({ items, onClose }: MoveDialogProps) {
  const folders = useLibraryStore((s) => s.folders);
  const targets = folders
    .filter(({ id }) => checkMove(items, id, folders).type === 'allowed')
    .map(({ id, parentId }) => ({
      id,
      path: folderPath(folders, id).join(' / '),
      isNotebook: parentId === null,
    }))
    .sort((a, b) => a.path.localeCompare(b.path));

  const moveTo = (folderId: string) => {
    onClose();
    void moveItems(items, folderId);
  };

  return (
    <Palette
      title={`Move ${describeItems(items)}`}
      placeholder={`Move ${describeItems(items)} to…`}
      emptyText={
        folders.length === 0
          ? 'Create a notebook first, then move this into it.'
          : 'No such folder.'
      }
      onClose={onClose}
    >
      {targets.map(({ id, path, isNotebook }) => (
        <PaletteItem
          key={id}
          id={id}
          searchText={path}
          icon={isNotebook ? <Notebook /> : <Folder />}
          onSelect={() => moveTo(id)}
        >
          {path}
        </PaletteItem>
      ))}
    </Palette>
  );
}
