import { AtSign } from 'lucide-react';
import { IconButton } from '@/shared/ui';
import { addNote, MAX_CHOSEN_NOTES, useChosenNotes } from '../../state/chosenNotes';

/** Lets the question use another document. Typing @ does the same. */
export function AddNoteButton({ documentId }: { documentId: string }) {
  const isFull = useChosenNotes(documentId).length >= MAX_CHOSEN_NOTES;
  return (
    <IconButton
      label="Use another note"
      shortcut="@"
      size="sm"
      tooltipSide="top"
      disabled={isFull}
      onClick={() => void addNote(documentId)}
      className="[&_svg]:size-3.5 pointer-coarse:[&_svg]:size-4"
    >
      <AtSign />
    </IconButton>
  );
}
