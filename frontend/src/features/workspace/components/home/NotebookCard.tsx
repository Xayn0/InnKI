import { CalendarPlus, Ellipsis, FolderInput, PencilLine, Share, Trash2 } from 'lucide-react';
import { openStudyDialog } from '@/features/study';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
} from '@/shared/ui';
import { shareItems } from '../../actions/shareActions';
import { formatEdited } from '../../lib/formatEdited';
import { LOOSE_NOTES, notebookItem, type NotebookSummary } from '../../model/notebooks';
import { openNotebook } from '../../state/navigation';
import { useUiStore } from '../../state/uiStore';

export function NotebookCard({ notebook }: { notebook: NotebookSummary }) {
  const { id, name, documentCount, updatedAt } = notebook;
  const isLoose = id === LOOSE_NOTES;
  const count = documentCount === 1 ? '1 document' : `${documentCount} documents`;
  return (
    <li className="group relative">
      <button
        type="button"
        onClick={() => openNotebook(id)}
        className="pressable flex h-36 w-full flex-col justify-between rounded-lg bg-surface-raised p-3.5 text-left shadow-xs ring-1 ring-border hover:ring-border-strong"
      >
        <span className="line-clamp-3 pr-6 text-base leading-snug font-medium text-pretty wrap-anywhere">
          {name}
        </span>
        <span className="text-xs text-fg-muted">
          <span className="block">{documentCount === 0 ? 'Empty' : count}</span>
          <span className="block">{formatEdited(updatedAt)}</span>
        </span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton
            label={`More for “${name}”`}
            size="sm"
            className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:top-1 pointer-coarse:right-1 pointer-coarse:opacity-100"
          >
            <Ellipsis />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {isLoose ? <LooseItems /> : <NotebookItems notebook={notebook} />}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

function NotebookItems({ notebook }: { notebook: NotebookSummary }) {
  const { openDialog } = useUiStore.getState();
  const items = [notebookItem(notebook)];
  return (
    <>
      <DropdownMenuItem
        icon={<CalendarPlus />}
        onSelect={() => openStudyDialog({ type: 'book', notebookId: notebook.id })}
      >
        Book a study session
      </DropdownMenuItem>
      <DropdownMenuItem
        icon={<PencilLine />}
        onSelect={() => openDialog({ type: 'name-notebook', notebookId: notebook.id })}
      >
        Rename
      </DropdownMenuItem>
      <DropdownMenuItem icon={<Share />} onSelect={() => void shareItems(items)}>
        Share as file
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        icon={<Trash2 />}
        tone="danger"
        onSelect={() => openDialog({ type: 'delete', items })}
      >
        Delete
      </DropdownMenuItem>
    </>
  );
}

/** The loose notes are no notebook, but can become one. */
function LooseItems() {
  return (
    <DropdownMenuItem
      icon={<FolderInput />}
      onSelect={() =>
        useUiStore.getState().openDialog({ type: 'name-notebook', notebookId: LOOSE_NOTES })
      }
    >
      Put all into a new notebook
    </DropdownMenuItem>
  );
}
