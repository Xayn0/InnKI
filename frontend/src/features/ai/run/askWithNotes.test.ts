import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderPart } from '@/features/archive';
import { createEmptyScene, type SceneData } from '@/features/canvas';
import { openForReading, type Repositories } from '@/services/persistence';
import type { AgentEvent, AgentRunRequest } from '../protocol';
import { getSession, useAssistantStore } from '../state/assistantStore';
import { addNote, chosenNotes } from '../state/chosenNotes';
import { serverVersion } from '../state/modelStore';
import { setNoteAccess } from '../state/noteAccess';
import type { AssistantMessage } from '../state/thread';
import { block, openScene, rect, sceneOf, stroke } from '../testing/fixtures';
import { setNoteLibrary, type OtherNote } from './noteLibrary';
import { forgetDocument, runAssistant, startNewThread } from './runAssistant';

vi.mock('@/features/auth', () => ({ getAccessToken: async () => null }));
vi.mock('@/features/archive', () => ({ renderPart: vi.fn() }));
vi.mock('../state/modelStore', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  serverVersion: vi.fn(),
}));
vi.mock('@/services/persistence', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  openForReading: vi.fn(),
}));

const DOC = 'sheet';
const question = { documentId: DOC, documentTitle: 'Sheet 5', instruction: 'Solve this' };
const LECTURE: OtherNote = { id: 'id-4', title: 'Lecture 4', kind: 'draft', folder: 'Algebra' };
const SCRIPT: OtherNote = { id: 'id-s', title: 'Script', kind: 'draft', folder: '' };
const SHEET: OtherNote = { id: DOC, title: 'Sheet 5', kind: 'draft', folder: '' };

const contents: Record<string, SceneData> = {
  [LECTURE.id]: sceneOf(
    block('b', rect(0, 0, 300, 80), 'Use Euclid'),
    stroke('s', rect(0, 200, 300, 30)),
  ),
  [SCRIPT.id]: createEmptyScene(),
};
const DONE: AgentEvent[] = [
  { type: 'message.delta', text: 'As in Lecture 4.' },
  { type: 'run.completed' },
];
const ASKS_FOR_LECTURE: AgentEvent[] = [
  { type: 'activity', id: 'tool-0', status: 'running', label: 'Looking into your notes' },
  { type: 'message.delta', text: 'Let me look.' },
  { type: 'notes.requested', noteIds: ['note-1'] },
];

/** What the server got, and what it answers to each request. */
let requests: AgentRunRequest[];
let answers: AgentEvent[][];
let sheet: ReturnType<typeof openScene>;

const lastAnswer = () => getSession(DOC).thread.at(-1) as AssistantMessage;
const activities = () => lastAnswer().activities.map(({ label, status }) => [label, status]);

async function choose(note: OtherNote) {
  setNoteLibrary({ list: () => [SHEET, LECTURE, SCRIPT], choose: async () => note });
  await addNote(DOC);
}

beforeEach(() => {
  Element.prototype.checkVisibility = () => false;
  requests = [];
  answers = [DONE];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, { body }: RequestInit) => {
      requests.push(JSON.parse(String(body)) as AgentRunRequest);
      const events = answers.shift() ?? DONE;
      return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''));
    }),
  );
  vi.mocked(serverVersion).mockResolvedValue(4);
  vi.mocked(renderPart).mockImplementation(async (_scene, worldRect) => ({
    imageBase64: 'aW1hZ2U=',
    mediaType: 'image/png',
    worldRect,
    widthPx: 100,
    heightPx: 100,
  }));
  const loadContent = async (id: string) => {
    const scene = contents[id];
    if (!scene) throw new Error('Not found');
    return { scene, camera: null, thread: [] };
  };
  vi.mocked(openForReading).mockReturnValue({
    workspace: { loadContent },
  } as unknown as Repositories);
  setNoteLibrary({ list: () => [SHEET, LECTURE, SCRIPT], choose: async () => null });
  sheet = openScene(DOC, sceneOf(stroke('line', rect(100, 100, 200, 30))));
});

afterEach(() => {
  sheet.close();
  useAssistantStore.setState({ sessions: {} });
  setNoteAccess(false);
  vi.unstubAllGlobals();
});

describe('notes that the user has added', () => {
  it('go along as text and pictures, with every question of the conversation', async () => {
    await choose(LECTURE);
    await runAssistant(question);
    await runAssistant(question);
    expect(requests).toHaveLength(2);
    for (const { notes, library } of requests) {
      expect(notes).toEqual([
        {
          title: 'Lecture 4',
          kind: 'draft',
          text: 'Use Euclid',
          isComplete: true,
          snapshots: [
            { imageBase64: 'aW1hZ2U=', mediaType: 'image/png', widthPx: 100, heightPx: 100 },
          ],
        },
      ]);
      expect(library).toEqual([]);
    }
    expect(activities()).toContainEqual(['Reading Lecture 4', 'done']);
  });

  it('do not go along with another conversation', async () => {
    await choose(LECTURE);
    await runAssistant(question);
    startNewThread(DOC);
    await runAssistant(question);
    expect(requests[1]?.notes).toEqual([]);
  });

  it('are never left out silently when the server is too old for them', async () => {
    vi.mocked(serverVersion).mockResolvedValue(3);
    setNoteAccess(true);
    await choose(LECTURE);
    await runAssistant(question);
    expect(requests[0]).not.toHaveProperty('notes');
    expect(requests[0]).not.toHaveProperty('library');
    expect(activities()).toEqual([[expect.stringContaining('written without them'), 'error']]);
  });

  it('stop the question when one cannot be read', async () => {
    await choose({ ...LECTURE, id: 'deleted' });
    await runAssistant(question);
    expect(requests).toEqual([]);
    expect(lastAnswer()).toMatchObject({
      status: 'failed',
      failure: { code: 'note_unavailable', message: expect.stringContaining('“Lecture 4”') },
    });
  });

  it('are gone from the conversation once they are deleted', async () => {
    await choose(LECTURE);
    forgetDocument(LECTURE.id);
    expect(chosenNotes(DOC)).toEqual([]);
  });
});

describe('looking into other notes', () => {
  it('is off until the user turns it on, and then tells only names', async () => {
    await runAssistant(question);
    expect(JSON.stringify(requests[0])).not.toContain('Lecture 4');

    setNoteAccess(true);
    await runAssistant(question);
    expect(requests[1]?.library).toEqual([
      { id: 'note-1', title: 'Lecture 4', folder: 'Algebra' },
      { id: 'note-2', title: 'Script' },
    ]);
    expect(JSON.stringify(requests[1])).not.toContain(LECTURE.id);
  });

  it('asks the same question once more, with the notes that the AI wants', async () => {
    setNoteAccess(true);
    await choose(SCRIPT);
    answers = [ASKS_FOR_LECTURE, DONE];
    await runAssistant(question);

    const [first, second] = requests;
    expect(first?.library).toEqual([{ id: 'note-1', title: 'Lecture 4', folder: 'Algebra' }]);
    expect(second).toMatchObject({ instruction: 'Solve this', history: [] });
    expect(second?.notes?.map(({ title }) => title)).toEqual(['Script', 'Lecture 4']);
    // So it cannot go on like this.
    expect(second).not.toHaveProperty('library');

    expect(getSession(DOC).thread).toHaveLength(2);
    expect(lastAnswer()).toMatchObject({ status: 'done', text: 'As in Lecture 4.' });
    expect(activities()).toEqual([
      ['Reading Script', 'done'],
      ['Reading Lecture 4', 'done'],
    ]);
  });
});
