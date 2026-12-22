import { FileText, PencilLine } from 'lucide-react';
import { useMemo } from 'react';
import { openInEditor } from '../../actions/libraryActions';
import { folderPath, recentDocuments } from '../../model/library';
import { useLibraryStore } from '../../state/libraryStore';
import { Palette, PaletteItem } from './Palette';

/** Jumps to any document by name. Recently edited ones come first. */
export function QuickOpen({ onClose }: { onClose: () => void }) {
  const folders = useLibraryStore((s) => s.folders);
  const documents = useLibraryStore((s) => s.documents);
  const recent = useMemo(() => recentDocuments(documents), [documents]);

  return (
    <Palette
      title="Go to document"
      placeholder="Search drafts and PDFs"
      emptyText={documents.length === 0 ? 'No documents yet.' : 'No document with that name.'}
      onClose={onClose}
    >
      {recent.map(({ id, title, folderId, kind }) => {
        const path = folderPath(folders, folderId).join(' / ');
        return (
          <PaletteItem
            key={id}
            id={id}
            searchText={`${title} ${path}`}
            icon={kind === 'pdf' ? <FileText /> : <PencilLine />}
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
