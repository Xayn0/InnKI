/** Shown when no tab is open: the way back to recent work, or to a fresh page. */
import { FileText, PencilLine } from 'lucide-react';
import { useMemo } from 'react';
import { Button, Kbd } from '@/shared/ui';
import { openInEditor } from '../../actions/libraryActions';
import { getWorkspaceAction } from '../../actions/workspaceActions';
import { recentDocuments } from '../../model/library';
import { useLibraryStore } from '../../state/libraryStore';

const RECENT_COUNT = 5;

export function NoOpenDocument() {
  const documents = useLibraryStore((s) => s.documents);
  const recent = useMemo(() => recentDocuments(documents).slice(0, RECENT_COUNT), [documents]);
  const newDraft = getWorkspaceAction('new-draft');
  const uploadPdf = getWorkspaceAction('upload-pdf');

  return (
    <div className="flex h-full flex-col items-center justify-center overflow-y-auto p-6">
      <div className="w-full max-w-72">
        <h1 className="text-base font-semibold text-balance">
          {recent.length > 0 ? 'Pick up where you left off' : 'Start with a blank page'}
        </h1>
        {recent.length > 0 && (
          <ul className="-mx-2 mt-2">
            {recent.map(({ id, title, kind }) => (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => openInEditor(id)}
                  className="pressable flex h-8 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-surface-hover active:bg-surface-active pointer-coarse:h-10"
                >
                  {kind === 'pdf' ? (
                    <FileText aria-hidden className="size-4 shrink-0 text-fg-muted" />
                  ) : (
                    <PencilLine aria-hidden className="size-4 shrink-0 text-fg-muted" />
                  )}
                  <span className="truncate">{title}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex gap-2">
          <Button variant="primary" onClick={newDraft.run}>
            New draft
          </Button>
          <Button onClick={uploadPdf.run}>Upload PDF</Button>
        </div>
        <p className="mt-4 text-fg-muted pointer-coarse:hidden">
          <Kbd shortcut={newDraft.shortcut ?? ''} className="text-sm" /> starts a draft from
          anywhere.
        </p>
      </div>
    </div>
  );
}
