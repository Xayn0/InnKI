import type { DeletedDocument } from '@/services/persistence';
import { Button } from '@/shared/ui';
import { toDocumentEntry, type DeletedDocumentEntry } from '../model/deletedEntries';
import { DocumentKindIcon } from './DocumentKindIcon';

interface DeletedFolderContentProps {
  documents: DeletedDocument[];
  isDisabled: boolean;
  onRestore: (entry: DeletedDocumentEntry) => void;
}

/** The documents of a deleted folder. Each of them can be restored on its own. */
export function DeletedFolderContent({
  documents,
  isDisabled,
  onRestore,
}: DeletedFolderContentProps) {
  return (
    <ul className="border-t border-border px-3 py-1.5 pl-10">
      {documents.map((document) => (
        <li
          key={document.id}
          className="flex items-center justify-between gap-2 py-1 text-xs text-fg-muted"
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate text-fg">
            <DocumentKindIcon kind={document.kind} className="size-3.5" />
            <span className="truncate">{document.title}</span>
          </span>
          <Button
            variant="ghost"
            size="sm"
            disabled={isDisabled}
            onClick={() => onRestore(toDocumentEntry(document))}
          >
            Restore to top level
          </Button>
        </li>
      ))}
    </ul>
  );
}
