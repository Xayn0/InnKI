import { renderPart } from '@/features/archive';
import { getCanvas, readScene, type Camera, type Rect, type SceneData } from '@/features/canvas';
import { openForReading, type Repositories } from '@/services/persistence';
import { truncate } from '@/shared/lib/truncate';
import { AssistantError } from '../api/AssistantError';
import { LIMITS, type AttachedNote } from '../protocol';
import type { OtherNote } from '../run/runBridge';
import { capture, toWireImage } from './capture';
import { readNoteText } from './noteText';
import { IMAGE_SIDE } from './planImages';
import { planNotePictures } from './planNotePictures';

const TOTAL = { pictures: 6, text: 60_000 };

interface LoadedNote {
  scene: SceneData;

  lastView: Rect | null;
}

export async function readNotes(
  notes: readonly OtherNote[],
  signal: AbortSignal,
): Promise<AttachedNote[]> {
  const repositories = openForReading();
  const room = {
    pictures: Math.min(LIMITS.notePictures, Math.floor(TOTAL.pictures / notes.length)),
    text: Math.min(LIMITS.noteText, Math.floor(TOTAL.text / notes.length)),
  };
  const attached: AttachedNote[] = [];

  for (const { id, title, kind } of notes) {
    const note = await loadNote(id, repositories).catch((error: unknown) => {
      console.warn('A note could not be read', error);
      throw unavailable(title);
    });
    signal.throwIfAborted();
    const content = await readContent(note, room, signal);
    attached.push({ title: truncate(title, LIMITS.title), kind, ...content });
  }
  return attached;
}

async function loadNote(documentId: string, { workspace }: Repositories): Promise<LoadedNote> {
  const canvas = getCanvas(documentId);
  if (canvas) return { scene: canvas.getScene(), lastView: canvas.getViewportWorldRect() };
  const { scene, camera } = await workspace.loadContent(documentId);
  return { scene: readScene(scene), lastView: camera && viewOf(camera) };
}

function viewOf({ x, y, zoom }: Camera): Rect {
  return { x, y, width: window.innerWidth / zoom, height: window.innerHeight / zoom };
}

async function readContent(
  { scene, lastView }: LoadedNote,
  room: { pictures: number; text: number },
  signal: AbortSignal,
): Promise<Omit<AttachedNote, 'title' | 'kind'>> {
  const plan = planNotePictures(scene, lastView, room.pictures);
  const render = (area: Rect) => renderPart(scene, area, IMAGE_SIDE);
  const pictures = await capture(render, plan.areas, signal);
  const text = await readNoteText(scene, lastView, room.text);
  signal.throwIfAborted();
  return {
    text: text.content || undefined,
    snapshots: pictures.map(toWireImage),
    isComplete: plan.isComplete && pictures.length === plan.areas.length && text.isComplete,
  };
}

function unavailable(title: string): AssistantError {
  return new AssistantError(
    'note_unavailable',
    `“${title}” could not be opened, so the question was not answered. Try again, or ask without this note.`,
  );
}
