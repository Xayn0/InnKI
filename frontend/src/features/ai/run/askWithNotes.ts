/**
 * Asks a question together with other notes of the user: those they have chosen, and those that the AI
 * asks for, if they allow it. The server cannot reach documents, so the AI asks by ending its run, and
 * the same question is then sent once more with these notes.
 */
import { truncate } from '@/shared/lib/truncate';
import { readNotes } from '../context/readNotes';
import {
  LIMITS,
  MISSING_NOTES_ACTIVITY,
  NOTES_VERSION,
  type AgentRunRequest,
  type AttachedNote,
} from '../protocol';
import { hasNoteAccess } from '../state/noteAccess';
import type { Activity } from '../state/thread';
import { otherNotes, type OtherNote } from './noteLibrary';

interface QuestionWithNotes {
  documentId: string;
  chosen: readonly OtherNote[];
  /** What the server understands. */
  version: number;
  signal: AbortSignal;
  /** Sends the question. Resolves to the ids of the notes that the AI needs before it can answer. */
  send: (attachments: Pick<AgentRunRequest, 'notes' | 'library'>) => Promise<readonly string[]>;
  onActivity: (activity: Activity) => void;
}

/** For an older server, or one that did not say in time what it understands. */
const NOT_SENT: Activity = {
  id: MISSING_NOTES_ACTIVITY,
  status: 'error',
  label: 'Your other notes could not be sent, so the answer was written without them.',
};

export async function askWithNotes({
  documentId,
  chosen,
  version,
  signal,
  send,
  onActivity,
}: QuestionWithNotes): Promise<void> {
  if (version < NOTES_VERSION) {
    if (chosen.length > 0) onActivity(NOT_SENT);
    await send({});
    return;
  }

  /** `news` are those that the activity log does not name yet. */
  const attach = async (notes: readonly OtherNote[], news = notes): Promise<AttachedNote[]> => {
    if (notes.length === 0) return [];
    const label = `Reading ${news.map(({ title }) => title).join(', ')}`;
    onActivity({ id: label, status: 'running', label });
    const attached = await readNotes(notes, signal);
    onActivity({ id: label, status: 'done', label });
    return attached;
  };

  const library = hasNoteAccess() ? listLibrary(documentId, chosen) : new Map<string, OtherNote>();
  const requested = await send({ notes: await attach(chosen), library: describe(library) });
  if (requested.length === 0) return;
  const opened = requested.flatMap((id) => library.get(id) ?? []);
  // Without the library, so that the AI cannot ask again.
  await send({ notes: await attach([...chosen, ...opened], opened) });
}

/** The notes that the AI may ask for, by ids that say nothing about the documents. */
function listLibrary(
  documentId: string,
  chosen: readonly OtherNote[],
): ReadonlyMap<string, OtherNote> {
  const chosenIds = new Set(chosen.map(({ id }) => id));
  const notes = otherNotes(documentId).filter(({ id }) => !chosenIds.has(id));
  return new Map(
    notes.slice(0, LIMITS.listedNotes).map((note, index) => [`note-${index + 1}`, note]),
  );
}

function describe(library: ReadonlyMap<string, OtherNote>): AgentRunRequest['library'] {
  return [...library].map(([id, { title, folder }]) => ({
    id,
    title: truncate(title, LIMITS.title),
    folder: truncate(folder, LIMITS.title) || undefined,
  }));
}
