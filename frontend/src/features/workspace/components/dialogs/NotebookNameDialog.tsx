import { useState, type FormEvent } from 'react';
import { Button, Dialog, DialogClose, DialogContent, DialogFooter, Input } from '@/shared/ui';
import {
  collectLooseNotes,
  createAndOpenNotebook,
  renameNotebook,
} from '../../actions/notebookActions';
import { LOOSE_NOTES } from '../../model/notebooks';
import { useLibraryStore } from '../../state/libraryStore';

const MAX_LENGTH = 100;

interface NotebookNameDialogProps {
  /** The one to rename, LOOSE_NOTES to make one of them, or nothing for a new one. */
  notebookId?: string;
  onClose: () => void;
}

/** The only question about a notebook: what it is called. */
export function NotebookNameDialog({ notebookId, onClose }: NotebookNameDialogProps) {
  const current = useLibraryStore((s) => s.folders.find(({ id }) => id === notebookId)?.name);
  const [name, setName] = useState(current ?? '');
  const isRenaming = current !== undefined;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === '') return;
    onClose();
    if (notebookId === LOOSE_NOTES) void collectLooseNotes(name);
    else if (notebookId) void renameNotebook(notebookId, name);
    else void createAndOpenNotebook(name);
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        size="sm"
        title={isRenaming ? 'Rename notebook' : 'New notebook'}
        description={notebookId === LOOSE_NOTES ? 'All your loose notes move into it.' : undefined}
      >
        <form onSubmit={submit}>
          <Input
            autoFocus
            value={name}
            maxLength={MAX_LENGTH}
            aria-label="Name of the notebook"
            placeholder="Linear algebra"
            enterKeyHint="done"
            onFocus={(event) => event.target.select()}
            onChange={(event) => setName(event.target.value)}
          />
          <DialogFooter>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="primary" disabled={name.trim() === ''}>
              {isRenaming ? 'Rename' : 'Create'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
