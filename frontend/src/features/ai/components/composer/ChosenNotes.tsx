import { X } from 'lucide-react';
import { removeNote, useChosenNotes } from '../../state/chosenNotes';

/** The other documents that go along with the questions of this conversation. */
export function ChosenNotes({ documentId }: { documentId: string }) {
  const notes = useChosenNotes(documentId);
  if (notes.length === 0) return null;
  return (
    <ul aria-label="Other notes for this conversation" className="flex flex-wrap gap-1 px-1.5 pt-1">
      {notes.map(({ id, title }) => (
        <li
          key={id}
          className="flex h-6 max-w-full items-center rounded-md bg-surface-hover pl-2 text-xs pointer-coarse:h-10 pointer-coarse:text-sm"
        >
          <span className="truncate">{title}</span>
          <button
            type="button"
            aria-label={`Remove ${title}`}
            onClick={() => removeNote(documentId, id)}
            className="pressable flex size-6 shrink-0 items-center justify-center rounded-md text-fg-muted hover:text-fg pointer-coarse:size-10"
          >
            <X aria-hidden className="size-3.5" />
          </button>
        </li>
      ))}
    </ul>
  );
}
