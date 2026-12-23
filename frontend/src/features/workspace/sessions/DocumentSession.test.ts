/** What is stored when a document is damaged, and when the page closes before a save is done. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddElementsCommand, RemoveElementsCommand, type SceneData } from '@/features/canvas';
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

afterEach(() => sessions.forEach((session) => session.dispose()));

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
