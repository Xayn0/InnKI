import { useMemo } from 'react';
import { folderPath, recentDocuments } from '../../model/library';
import { documentsIn } from '../../model/notebooks';
import { useLibraryStore } from '../../state/libraryStore';
import { openInEditor } from '../../state/navigation';
import { usePlaceStore } from '../../state/placeStore';
import { DocumentIcon } from '../DocumentIcon';
import { Palette, PaletteItem } from './Palette';

/**
 * Jumps to a document of the open notebook by name, or to any document from the dashboard. Recently edited
 * ones come first.
 */
export function QuickOpen({ onClose }: { onClose: () => void }) {
  const folders = useLibraryStore((s) => s.folders);
  const documents = useLibraryStore((s) => s.documents);
  const notebookId = usePlaceStore((s) => s.notebookId);
  const recent = useMemo(
    () =>
      recentDocuments(
        notebookId === null ? documents : documentsIn(notebookId, folders, documents),
      ),
    [notebookId, folders, documents],
  );

  return (
    <Palette
      title="Go to document"
      placeholder="Search drafts and PDFs"
      emptyText={recent.length === 0 ? 'No documents yet.' : 'No document with that name.'}
      onClose={onClose}
    >
      {recent.map(({ id, title, folderId, kind }) => {
        // Inside a notebook, its name goes without saying.
        const path = folderPath(folders, folderId)
          .slice(notebookId === null ? 0 : 1)
          .join(' / ');
        return (
          <PaletteItem
            key={id}
            id={id}
            searchText={`${title} ${path}`}
            icon={<DocumentIcon kind={kind} />}
            detail={path}
            onSelect={() => {
              onClose();
              openInEditor(id);
            }}
          >
            {title}
          </PaletteItem>
        );
      })}
    </Palette>
  );
}
