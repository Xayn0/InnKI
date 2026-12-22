import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RemoveElementsCommand, UpdateElementsCommand } from '@/features/canvas';
import type { PendingProposal } from '../proposals/PendingProposal';
import { getSession, useAssistantStore } from '../state/assistantStore';
import { block, openCanvas, openScene, rect, sceneOf, stroke } from '../testing/fixtures';
import { acceptPending, addPending, rejectPending } from './pendingChanges';

const DOC = 'doc';
const LINE = rect(100, 100, 200, 30);
const initial = sceneOf(stroke('line', LINE), block('b', rect(100, 300, 200, 40), 'old'));

const add: PendingProposal = {
  id: 'add',
  kind: 'add',
  element: block('new', rect(400, 100, 200, 100)),
};
const edit: PendingProposal = {
  id: 'edit',
  kind: 'edit',
  blockId: 'b',
  data: { kind: 'markdown', markdown: 'new' },
  size: { width: 250, height: 90 },
  offset: { x: 0, y: 0 },
  replacement: block('replacement', rect(100, 300, 250, 90), 'new'),
};
const mark: PendingProposal = {
  id: 'mark',
  kind: 'mark',
  element: {
    id: 'circle',
    type: 'annotation',
    author: 'ai',
    createdAt: 0,
    style: 'circle',
    color: 'ink.ai',
    ...LINE,
  },
  target: [{ id: 'line', x: LINE.x, y: LINE.y }],
};
const eraseBlock: PendingProposal = { id: 'erase', kind: 'erase', elementIds: ['b'] };

let canvas: ReturnType<typeof openScene>;
const scene = () => canvas.store.getState().scene;
const ghosts = () => canvas.store.getState().preview;
const removeByUser = (id: string) =>
  canvas.store.getState().execute(RemoveElementsCommand.fromScene(scene(), [id]));

beforeEach(() => {
  canvas = openScene(DOC, initial);
});

afterEach(() => {
  rejectPending(DOC);
  canvas.close();
  useAssistantStore.setState({ sessions: {} });
});

describe('pending changes', () => {
  it('show as ghosts without touching the scene', () => {
    addPending(DOC, add);
    addPending(DOC, edit);
    expect(ghosts().map(({ proposalId, replacesIds }) => [proposalId, replacesIds])).toEqual([
      ['add', []],
      ['edit', ['b']],
    ]);
    expect(scene()).toBe(initial);
  });

  it('are accepted all at once as a single undo step', () => {
    for (const proposal of [add, edit, mark]) addPending(DOC, proposal);
    acceptPending(DOC);
    expect(scene().order).toEqual(['line', 'b', 'new', 'circle']);
    expect(scene().elements['b']).toMatchObject({ data: { markdown: 'new' }, height: 90 });
    expect(ghosts()).toEqual([]);

    canvas.store.getState().undo();
    expect(scene()).toEqual(initial);
    expect(canvas.store.getState().canUndo).toBe(false);
  });

  it('are accepted and rejected one by one', () => {
    addPending(DOC, add);
    addPending(DOC, mark);
    acceptPending(DOC, 'mark');
    expect(scene().order).toContain('circle');
    rejectPending(DOC, 'add');
    expect(scene().order).not.toContain('new');
    expect(getSession(DOC).pending).toEqual([]);
  });

  it('replace an earlier edit of the same block', () => {
    addPending(DOC, edit);
    addPending(DOC, { ...edit, id: 'edit-2' });
    expect(getSession(DOC).pending.map(({ id }) => id)).toEqual(['edit-2']);
  });

  it('apply and undo cleanly when a block is edited and then erased', () => {
    addPending(DOC, edit);
    addPending(DOC, eraseBlock);
    acceptPending(DOC);
    expect(scene().order).toEqual(['line']);
    canvas.store.getState().undo();
    expect(scene()).toEqual(initial);
  });
});

describe('when the user changes the canvas in the meantime', () => {
  it('a mark follows the writing it is on', () => {
    addPending(DOC, mark);
    const moved = stroke('line', { ...LINE, x: 160, y: 90 });
    canvas.store.getState().execute(UpdateElementsCommand.fromScene(scene(), [moved]));
    expect(ghosts()[0]?.elements[0]).toMatchObject({ x: 160, y: 90 });
    acceptPending(DOC);
    expect(scene().elements['circle']).toMatchObject({ x: 160, y: 90 });
  });

  it('marks and erasures of deleted content disappear', () => {
    addPending(DOC, mark);
    addPending(DOC, eraseBlock);
    removeByUser('line');
    removeByUser('b');
    expect(getSession(DOC).pending).toEqual([]);
    expect(ghosts()).toEqual([]);
  });

  it('an edited block keeps the position the user gave it', () => {
    addPending(DOC, edit);
    const moved = block('b', rect(500, 500, 200, 40), 'old');
    canvas.store.getState().execute(UpdateElementsCommand.fromScene(scene(), [moved]));
    acceptPending(DOC);
    expect(scene().elements['b']).toMatchObject({ x: 500, y: 500, data: { markdown: 'new' } });
  });

  it('accepting the edit of a deleted block brings the new version back', () => {
    addPending(DOC, edit);
    removeByUser('b');
    acceptPending(DOC);
    expect(scene().order).toEqual(['line', 'replacement']);
  });
});

it('keeps pending changes while the tab is closed and shows them when it opens again', () => {
  canvas.close();
  addPending(DOC, add);
  acceptPending(DOC);
  expect(getSession(DOC).pending).toHaveLength(1);

  const reopened = openCanvas(DOC, canvas.store, rect(0, 0, 1000, 800));
  expect(ghosts()).toHaveLength(1);
  acceptPending(DOC);
  expect(scene().order).toContain('new');
  reopened.close();
});
