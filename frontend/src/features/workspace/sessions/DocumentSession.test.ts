/** What is stored when a document is damaged, and when the page closes before a save is done. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AddElementsCommand,
  RemoveElementsCommand,
  UpdateElementsCommand,
  type SceneData,
} from '@/features/canvas';
import { createEmptyScene } from '@/features/canvas/model/types';
import { trackWork, type DocumentContent, type StoredChatMessage } from '@/services/persistence';
import { forgetDocument, hydrateThread } from '@/features/ai';
import { stroke } from '../testing/fixtures';
import { createMemoryRepositories, type MemoryRepositories } from '../testing/memoryRepositories';
import { DocumentSession } from './DocumentSession';

const DOC = 'doc';

let repositories: MemoryRepositories;
let sessions: DocumentSession[];

const load = async () => {
  const session = await DocumentSession.load(DOC, repositories, () => {});
  sessions.push(session);
  return session;
};
const draw = ({ scene }: DocumentSession, id: string) =>
  scene.getState().execute(new AddElementsCommand([stroke(id)]));
const erase = ({ scene }: DocumentSession, id: string) =>
  scene.getState().execute(RemoveElementsCommand.fromScene(scene.getState().scene, [id]));
const shown = ({ scene }: DocumentSession) => scene.getState().scene.order;
const stored = () => repositories.contents.get(DOC)?.scene;

function seed(...ids: string[]): SceneData {
  const elements = Object.fromEntries(ids.map((id) => [id, stroke(id)]));
  const scene: SceneData = { version: 1, paper: 'dots', elements, order: ids };
  repositories.seed(DOC, { scene });
  return scene;
}

beforeEach(() => {
  localStorage.clear();
  repositories = createMemoryRepositories('local');
  sessions = [];
});

afterEach(() => {
  sessions.forEach((session) => session.dispose());
  // An assistant that is still running would keep its answers for the next test.
  forgetDocument(DOC);
});

describe('a document with a damaged element', () => {
  let damaged: SceneData;

  beforeEach(() => {
    damaged = seed('good', 'bad');
    Object.assign(damaged.elements['bad'] ?? {}, { points: 'none' });
  });

  it('opens without it and says so', async () => {
    const session = await load();
    expect(shown(session)).toEqual(['good']);
    expect(session.damagedCount).toBe(1);
  });

  it('is stored unchanged when the user only looked around', async () => {
    const session = await load();
    session.setCamera({ x: 5, y: 5, zoom: 2 });
    await session.flush();
    expect(repositories.contents.get(DOC)?.camera).toEqual({ x: 5, y: 5, zoom: 2 });
    expect(stored()).toBe(damaged);
  });

  it('loses only that element once the user changes something', async () => {
    const session = await load();
    draw(session, 'new');
    await session.flush();
    expect(stored()?.order).toEqual(['good', 'new']);
  });
});

describe('closing the page before a save is done', () => {
  /** The page is gone: nothing that was going on finishes. */
  const closePage = (session: DocumentSession) => {
    session.noteUnsaved();
    session.dispose();
  };

  it('keeps the last changes, and saves them on the next visit', async () => {
    seed('old', 'other');
    const session = await load();
    session.setCamera({ x: 5, y: 5, zoom: 2 });
    draw(session, 'last');
    erase(session, 'old');
    closePage(session);
    expect(stored()?.order).toEqual(['old', 'other']);

    const reopened = await load();
    expect(shown(reopened)).toEqual(['other', 'last']);
    expect(reopened.getCamera()).toEqual({ x: 5, y: 5, zoom: 2 });
    await reopened.flush();
    expect(stored()?.order).toEqual(['other', 'last']);
    expect(localStorage).toHaveLength(0);
  });

  it('adds them to what was saved elsewhere in the meantime', async () => {
    seed('old');
    const session = await load();
    draw(session, 'last');
    closePage(session);
    const other = await load();
    erase(other, 'last');
    draw(other, 'elsewhere');
    await other.flush();

    draw(session, 'last');
    closePage(session);
    expect(shown(await load())).toEqual(['old', 'elsewhere', 'last']);
  });

  it('forgets the note when the save finishes after all', async () => {
    seed();
    const session = await load();
    draw(session, 'last');
    session.noteUnsaved();
    expect(localStorage).toHaveLength(1);
    await session.flush();
    expect(localStorage).toHaveLength(0);
  });

  it('notes nothing when everything is saved', async () => {
    seed('old');
    const session = await load();
    session.noteUnsaved();
    expect(localStorage).toHaveLength(0);
  });

  it('opens normally when the note is unreadable', async () => {
    seed('old');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    localStorage.setItem(`innki.unsaved.${DOC}`, '{"changed":[{"id":"x"}');
    expect(shown(await load())).toEqual(['old']);
    localStorage.setItem(`innki.unsaved.${DOC}`, '{"changed":[{"id":"x"}],"removed":[]}');
    expect(shown(await load())).toEqual(['old']);
  });
});

describe('a page that closes while a save is on its way', () => {
  /** What the server has received. The page never hears of it. */
  let arrived: DocumentContent | null;

  /** Sends the last stroke and closes the page before the answer. */
  async function closeDuringSave(session: DocumentSession): Promise<void> {
    vi.spyOn(repositories.workspace, 'saveContent').mockImplementationOnce((_, content) => {
      arrived = content;
      return new Promise(() => {});
    });
    void session.flush();
    session.noteUnsaved();
    session.dispose();
    forgetDocument(DOC);
  }

  const storeElsewhere = (change: (content: DocumentContent) => DocumentContent) => {
    if (!arrived) throw new Error('Nothing was sent.');
    repositories.contents.set(DOC, change(structuredClone(arrived)));
  };

  beforeEach(() => {
    arrived = null;
  });

  it('does not bring back what was erased on another device', async () => {
    seed('old');
    const session = await load();
    draw(session, 'last');
    await closeDuringSave(session);
    const scene: SceneData = { version: 1, paper: 'dots', elements: {}, order: [] };
    storeElsewhere((content) => ({ ...content, scene }));

    const reopened = await load();
    await reopened.flush();
    expect(shown(reopened)).toEqual([]);
    expect(stored()?.order).toEqual([]);
    expect(localStorage).toHaveLength(0);
  });

  it('does not take back what was written on another device', async () => {
    seed('old');
    const session = await load();
    session.scene
      .getState()
      .execute(
        UpdateElementsCommand.fromScene(session.scene.getState().scene, [
          { ...stroke('old'), color: 'ink.blue' },
        ]),
      );
    await closeDuringSave(session);
    storeElsewhere((content) => ({
      ...content,
      scene: { ...content.scene, elements: { old: { ...stroke('old'), color: 'ink.red' } } },
    }));

    const reopened = await load();
    await reopened.flush();
    expect(stored()?.elements['old']).toMatchObject({ color: 'ink.red' });
    expect(reopened.conflictCount).toBe(0);
  });

  it('saves again what did not arrive', async () => {
    seed('old');
    const session = await load();
    draw(session, 'last');
    await closeDuringSave(session);

    const reopened = await load();
    await reopened.flush();
    expect(stored()?.order).toEqual(['old', 'last']);
  });
});

describe('a page that disappears without a word', () => {
  /** As after a crash: nothing runs any more, not even what a closing page does. */
  const crash = (session: DocumentSession) => session.dispose();

  it('has noted what it could not save', async () => {
    seed('old');
    const session = await load();
    repositories.isOffline = true;
    draw(session, 'first');
    await session.flush();
    draw(session, 'second');
    await session.flush();
    crash(session);

    repositories.isOffline = false;
    expect(shown(await load())).toEqual(['old', 'first', 'second']);
  });

  it('has noted which saves may have arrived', async () => {
    seed('old');
    const session = await load();
    draw(session, 'last');
    vi.spyOn(repositories.workspace, 'saveContent').mockImplementationOnce((_, content) => {
      repositories.contents.set(DOC, content);
      return new Promise(() => {});
    });
    // The user goes to another app, and the tablet ends the page before the server has answered.
    session.noteUnsaved();
    void session.flush();
    crash(session);

    const elsewhere = repositories.contents.get(DOC);
    if (!elsewhere) throw new Error('Nothing was sent.');
    repositories.contents.set(DOC, { ...elsewhere, scene: createEmptyScene() });
    expect(shown(await load())).toEqual([]);
  });

  it('is not confused with one that is still open, which saves its notes itself', async () => {
    seed('old');
    const note = {
      steps: [
        { elements: [{ id: 'last', after: stroke('last') }], newMessages: [], removedMessages: [] },
      ],
      camera: null,
    };
    localStorage.setItem(
      `innki.unsaved.${DOC}.other`,
      JSON.stringify({ owner: null, value: note }),
    );
    const held = [{ name: 'innki.page.other' }];
    vi.stubGlobal('navigator', { locks: { query: async () => ({ held }) } });
    expect(shown(await load())).toEqual(['old']);

    held.pop();
    expect(shown(await load())).toEqual(['old', 'last']);
    vi.unstubAllGlobals();
  });
});

it('leaves no note of an account that is not signed in here any more', async () => {
  seed('old');
  const session = await load();
  Object.assign(repositories, { accountId: 'ada' });
  draw(session, 'last');
  session.noteUnsaved();
  expect(localStorage).toHaveLength(0);
});

describe('the conversation of a document', () => {
  const answer: StoredChatMessage[] = [
    { id: 'q', role: 'user', text: 'Why?', createdAt: '2026-01-01T10:00:00Z' },
    { id: 'a', role: 'assistant', text: 'Because.', createdAt: '2026-01-01T10:00:00Z' },
  ];

  it('is saved if an answer arrived while the document was closed', async () => {
    seed('old');
    hydrateThread(DOC, answer);
    const session = await load();
    expect(session.hasUnsavedWork()).toBe(true);
    await session.flush();
    expect(repositories.contents.get(DOC)?.thread).toEqual(answer);
  });

  it('is noted when the page closes before it is saved', async () => {
    seed('old');
    hydrateThread(DOC, answer);
    const session = await load();
    session.noteUnsaved();
    session.dispose();
    forgetDocument(DOC);

    await (await load()).flush();
    expect(repositories.contents.get(DOC)?.thread).toEqual(answer);
  });
});

it('counts looking around as saved, also when it could not be stored', async () => {
  seed('old');
  const session = await load();
  session.setCamera({ x: 5, y: 5, zoom: 2 });
  repositories.isOffline = true;
  expect(await session.flush()).toBe(false);
  expect(session.hasUnsavedWork()).toBe(false);
  draw(session, 'new');
  expect(session.hasUnsavedWork()).toBe(true);
});

it('waits for a picture that is still being stored before everything counts as saved', async () => {
  seed('old');
  const session = await load();
  const upload = new Promise<void>((resolve) => setTimeout(resolve, 20)).then(() =>
    draw(session, 'picture'),
  );
  void trackWork(session.scene, upload);
  expect(session.isReceiving()).toBe(true);
  await session.flush();
  expect(stored()?.order).toEqual(['old', 'picture']);
  expect(session.isReceiving()).toBe(false);
});

describe('version history in a session', () => {
  const chat: StoredChatMessage[] = [
    { id: 'q', role: 'user', text: 'Explain step 2', createdAt: '2026-12-24T10:00:00Z' },
    { id: 'a', role: 'assistant', text: 'Here is why.', createdAt: '2026-12-24T10:00:01Z' },
  ];

  it('records the opening state on first change and never lets a history failure break saving', async () => {
    seed('initial');
    repositories.isHistoryUnavailable = true;
    const session = await load();
    draw(session, 'added');
    expect(await session.flush()).toBe(true);
    expect(stored()?.order).toEqual(['initial', 'added']);
    expect(repositories.versions).toHaveLength(0);

    repositories.isHistoryUnavailable = false;
    draw(session, 'more');
    expect(await session.flush()).toBe(true);
    await session.prepareHistory();
    expect(repositories.versions).toHaveLength(1);
    expect(repositories.versions[0]?.scene.order).toEqual(['initial']);
  });

  it('restores a version as one undo step, saves the prior state, and keeps the AI conversation', async () => {
    const initial = seed('v1');
    const session = await load();
    hydrateThread(DOC, chat);
    draw(session, 'v2');
    await session.flush();

    await session.restoreScene(initial);
    expect(shown(session)).toEqual(['v1']);
    expect(session.getContent().thread).toEqual(chat);
    expect(
      repositories.versions.some(
        (v) => v.reason === 'before-restore' && v.scene.order.includes('v2'),
      ),
    ).toBe(true);

    // One undo step brings back the canvas from before the restore.
    session.scene.getState().undo();
    expect(shown(session)).toEqual(['v1', 'v2']);
    expect(session.getContent().thread).toEqual(chat);
  });
});
