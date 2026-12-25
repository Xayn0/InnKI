import { Plus } from 'lucide-react';
import { useMemo } from 'react';
import { RecentlyDeletedEntry } from '@/features/history';
import { BookButton, StudyStrip } from '@/features/study';
import { Button } from '@/shared/ui';
import { openExample } from '../../actions/notebookActions';
import { getWorkspaceAction } from '../../actions/workspaceActions';
import { listNotebooks } from '../../model/notebooks';
import { useLibraryStore } from '../../state/libraryStore';
import { useUiStore } from '../../state/uiStore';
import { AddFilesMenu } from '../sidebar/AddFilesMenu';
import { NotebookCard } from './NotebookCard';

export function NotebooksPage() {
  const folders = useLibraryStore((s) => s.folders);
  const documents = useLibraryStore((s) => s.documents);
  const notebooks = useMemo(() => listNotebooks(folders, documents), [folders, documents]);
  const newNotebook = getWorkspaceAction('new-notebook');

  if (notebooks.length === 0) return <FirstNotebook />;
  return (
    <div className="space-y-6">
      <StudyStrip />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold">Notebooks</h1>
        <AddFilesMenu />
        <BookButton variant="secondary" />
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-3">
        <li>
          <button
            type="button"
            onClick={newNotebook.run}
            className="pressable flex h-36 w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border-strong font-medium text-fg-muted hover:border-fg-subtle hover:bg-surface-hover hover:text-fg"
          >
            <Plus aria-hidden className="size-5" />
            {newNotebook.label}
          </button>
        </li>
        {notebooks.map((notebook) => (
          <NotebookCard key={notebook.id} notebook={notebook} />
        ))}
      </ul>
      <div className="max-w-60">
        <DeletedEntry />
      </div>
    </div>
  );
}

/** For somebody who has nothing here yet: one thing to do, and two ways around it. */
function FirstNotebook() {
  const newNotebook = getWorkspaceAction('new-notebook');
  const openFile = getWorkspaceAction('open-file');
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center text-center">
      <StudyStrip />
      <button
        type="button"
        onClick={newNotebook.run}
        className="pressable group flex flex-col items-center gap-4 rounded-xl px-10 py-8 hover:bg-surface-hover"
      >
        <span className="flex size-14 items-center justify-center rounded-full bg-accent text-accent-fg group-hover:bg-accent-hover">
          <Plus aria-hidden className="size-7" />
        </span>
        <span className="text-lg font-semibold">{newNotebook.label}</span>
      </button>
      <p className="mt-2 max-w-80 text-pretty text-fg-muted">
        One for each subject. Everything about it stays together, and nothing else gets in the way.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button variant="ghost" onClick={() => void openExample()}>
          See an example
        </Button>
        <Button variant="ghost" onClick={openFile.run}>
          {openFile.label}
        </Button>
      </div>
      <div className="mt-6">
        <DeletedEntry />
      </div>
    </div>
  );
}

function DeletedEntry() {
  return (
    <RecentlyDeletedEntry
      hidesWhenEmpty
      onOpen={() => useUiStore.getState().openDialog({ type: 'recently-deleted' })}
    />
  );
}
