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
import { otherNotes, type OtherNote } from './runBridge';

interface QuestionWithNotes {
  documentId: string;
  chosen: readonly OtherNote[];

  version: number;
  signal: AbortSignal;

  send: (attachments: Pick<AgentRunRequest, 'notes' | 'library'>) => Promise<readonly string[]>;
  onActivity: (activity: Activity) => void;
}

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

  await send({ notes: await attach([...chosen, ...opened], opened) });
}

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
