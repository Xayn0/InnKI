/** How a note of unsaved changes meets a document that went on without it. */
import { describe, expect, it } from 'vitest';
import type { CanvasElement, SceneData } from '@/features/canvas';
import type { DocumentContent, SaveMark, StoredChatMessage } from '@/services/persistence';
import { applyChanges, describeChanges, readChanges, type DocumentState } from './unsavedChanges';

const MARK: SaveMark = { page: 'closed', count: 3 };

function text(id: string, value = id, x = 0): CanvasElement {
  const place = { x, y: 0, width: 100, height: 20 };
  const base = { id, author: 'user' as const, createdAt: 0, ...place };
  return { ...base, type: 'text', text: value, fontSize: 16, color: 'ink.default' };
}

function sceneOf(...elements: CanvasElement[]): SceneData {
  return {
    version: 1,
    paper: 'dots',
    elements: Object.fromEntries(elements.map((element) => [element.id, element])),
    order: elements.map(({ id }) => id),
  };
}

function state(...elements: CanvasElement[]): DocumentState {
  return { scene: sceneOf(...elements), thread: [] };
}

function stored(elements: CanvasElement[], saves?: SaveMark[]): DocumentContent {
  // As it comes back from Postgres: equal, but no longer the same objects.
  return { ...structuredClone(state(...elements)), camera: null, saves };
}

function message(id: string, minute: number): StoredChatMessage {
  return { id, role: 'user', text: id, createdAt: `2026-01-01T10:0${minute}:00Z` };
}

/** A note goes through localStorage. */
function noteOf(...args: Parameters<typeof describeChanges>) {
  const note = readChanges(JSON.parse(JSON.stringify(describeChanges(...args))));
  if (!note) throw new Error('The note is empty.');
  return note;
}

const values = ({ scene }: { scene: SceneData }) =>
  scene.order.map((id) => {
    const element = scene.elements[id];
    return element?.type === 'text' ? element.text : '';
  });

describe('changes that were never sent', () => {
  it('are applied to what nobody else has touched', () => {
    const before = state(text('kept'), text('edited', 'old'), text('erased'));
    const after = state(text('kept'), text('edited', 'new'), text('added'));
    // "kept" is another object in `after`, so it counts as changed, but not as different.
    const note = noteOf(before, [], after, null);
    const elsewhere = [...Object.values(before.scene.elements), text('theirs')];
    const result = applyChanges(stored(elsewhere), note);
    expect(values(result)).toEqual(['kept', 'new', 'theirs', 'added']);
    expect(result.conflicts).toBe(0);
  });

  it('keep an edit that was removed elsewhere, and an edit from elsewhere that was removed here', () => {
    const before = state(text('mine'), text('theirs'));
    const note = noteOf(before, [], state(text('mine', 'my edit')), null);
    const result = applyChanges(stored([text('theirs', 'their edit')]), note);
    expect(values(result)).toEqual(['their edit', 'my edit']);
    expect(result.conflicts).toBe(0);
  });

  it('keep both versions of what was edited on both sides, one below the other', () => {
    const note = noteOf(state(text('a', 'old')), [], state(text('a', 'mine')), null);
    const result = applyChanges(stored([text('a', 'theirs')]), note);
    expect(values(result)).toEqual(['theirs', 'mine']);
    expect(result.conflicts).toBe(1);
    const [theirs, mine] = result.scene.order.map((id) => result.scene.elements[id]);
    expect(mine?.y).toBeGreaterThan((theirs?.y ?? 0) + (theirs?.height ?? 0));

    // Two windows can find the same note.
    const again = applyChanges({ ...stored([]), scene: result.scene }, note);
    expect(again.scene).toBe(result.scene);
  });

  it('do not make a copy for another place alone', () => {
    const note = noteOf(state(text('a')), [], state(text('a', 'a', 50)), null);
    const result = applyChanges(stored([text('a', 'a', 80)]), note);
    expect(result.scene.elements['a']?.x).toBe(80);
    expect(result.conflicts).toBe(0);
  });

  it('include the paper and the messages', () => {
    const [old, deleted, added] = [message('old', 0), message('deleted', 1), message('added', 3)];
    const before = { scene: sceneOf(), thread: [old, deleted] };
    const after = { scene: { ...sceneOf(), paper: 'grid' as const }, thread: [old, added] };
    const theirs = message('theirs', 2);
    const now = { ...stored([]), thread: [old, deleted, theirs] };
    const result = applyChanges(now, noteOf(before, [], after, null));
    expect(result.scene.paper).toBe('grid');
    expect(result.thread.map(({ id }) => id)).toEqual(['old', 'theirs', 'added']);
  });
});

describe('changes that were sent before the page closed', () => {
  const before = state(text('old'));
  const sent = { ...state(text('old'), text('sent', 'Outline')), mark: MARK };

  it('are left alone if they arrived, whatever happened to them since', () => {
    const note = noteOf(before, [sent], sent, null);
    const edited = stored([text('old'), text('sent', 'Outline and more')], [MARK]);
    expect(applyChanges(edited, note).scene).toBe(edited.scene);
    // A later save of the same page includes the earlier ones.
    const erased = stored([], [{ ...MARK, count: MARK.count + 1 }]);
    expect(applyChanges(erased, note).scene).toBe(erased.scene);
  });

  it('are applied if they did not arrive', () => {
    const note = noteOf(before, [sent], sent, null);
    const others = [{ page: 'other', count: 9 }];
    expect(values(applyChanges(stored([text('old')], others), note))).toEqual(['old', 'Outline']);
  });

  it('are the basis of what was done after them', () => {
    const after = state(text('old'), text('sent', 'Outline, longer'), text('last'));
    const note = noteOf(before, [sent], after, null);
    const arrived = stored([text('old'), text('sent', 'Outline')], [MARK]);
    expect(values(applyChanges(arrived, note))).toEqual(['old', 'Outline, longer', 'last']);
    expect(values(applyChanges(stored([text('old')]), note))).toEqual(values(after));
  });
});

describe('a note of an earlier version', () => {
  const read = (note: object) => {
    const changes = readChanges(note);
    if (!changes) throw new Error('The note was not read.');
    return changes;
  };

  it('adds what is missing, but replaces and removes nothing', () => {
    const note = read({
      changed: [text('new'), text('a', 'from the note')],
      removed: ['b'],
      camera: { x: 1, y: 2, zoom: 1 },
    });
    expect(note.camera).toEqual({ x: 1, y: 2, zoom: 1 });
    const result = applyChanges(stored([text('a', 'newer work'), text('b')]), note);
    expect(values(result)).toEqual(['newer work', 'b', 'new', 'from the note']);
    expect(result.conflicts).toBe(1);
  });

  it('changes nothing if its save arrived after all', () => {
    const document = stored([text('a')]);
    const note = read({ changed: [text('a')], removed: [], camera: null });
    expect(applyChanges(document, note).scene).toBe(document.scene);
  });

  it.each([null, 5, {}, { changed: 'x' }, { steps: [{}] }])('is ignored if it is %j', (value) => {
    expect(readChanges(value)).toBeNull();
  });
});
