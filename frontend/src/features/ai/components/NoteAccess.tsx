import { Switch } from '@/shared/ui';
import { LOOKS_INTO_NOTES, setNoteAccess, useNoteAccess } from '../state/noteAccess';

/** What the AI gets to see of other notes. Belongs below the list that the user chooses one from. */
export function NoteAccess() {
  const isAllowed = useNoteAccess();
  return (
    <div className="shrink-0 border-t border-border px-3.5 py-3">
      <label className="flex cursor-pointer items-center justify-between gap-4 pointer-coarse:min-h-10">
        {LOOKS_INTO_NOTES}
        <Switch checked={isAllowed} onCheckedChange={setNoteAccess} />
      </label>
      <p className="mt-1 text-xs text-pretty text-fg-muted">
        Only when you ask something, the AI gets the notes that you add, and with this on also the
        titles of the others and up to three that it opens.
      </p>
    </div>
  );
}
