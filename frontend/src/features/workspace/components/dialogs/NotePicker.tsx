import { NoteAccess, type OtherNote } from '@/features/ai';
import { DocumentIcon } from '../DocumentIcon';
import { Palette, PaletteItem } from './Palette';

interface NotePickerProps {
  /** The latest ones first. */
  notes: readonly OtherNote[];
  /** Null when the user closes the list without a choice. */
  onChoose: (note: OtherNote | null) => void;
}

/** Chooses another document for a question to the assistant. */
export function NotePicker({ notes, onChoose }: NotePickerProps) {
  return (
    <Palette
      title="Use another note"
      placeholder="Search your other notes"
      emptyText={
        notes.length === 0 ? 'There are no other notes to add.' : 'No note with that name.'
      }
      onClose={() => onChoose(null)}
      footer={<NoteAccess />}
    >
      {notes.map((note) => (
        <PaletteItem
          key={note.id}
          id={note.id}
          searchText={`${note.title} ${note.folder}`}
          icon={<DocumentIcon kind={note.kind} />}
          detail={note.folder}
          onSelect={() => onChoose(note)}
        >
          {note.title}
        </PaletteItem>
      ))}
    </Palette>
  );
}
