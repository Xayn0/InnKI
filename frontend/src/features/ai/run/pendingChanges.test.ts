import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AddElementsCommand,
  RemoveElementsCommand,
  UpdateElementsCommand,
} from '@/features/canvas';
import type { PendingProposal } from '../proposals/PendingProposal';
import { getSession, useAssistantStore } from '../state/assistantStore';
import {
  block,
  openCanvas,
  openScene,
  rect,
  sceneOf,
  stroke,
  typedResult,
} from '../testing/fixtures';
import { setDocumentCreator, type CreateDocument } from './runBridge';
import {
  acceptPending,
  addPending,
  rejectPending,
  takeBackPending,
  toggleOriginal,
} from './pendingChanges';

const DOC = 'doc';
const LINE = rect(100, 100, 200, 30);
const initial = sceneOf(stroke('line', LINE), block('b', rect(100, 300, 200, 40), 'old'));

const add: PendingProposal = {
  id: 'add',
  kind: 'add',
  ...typedResult('new', rect(400, 100, 200, 100)),
};
const edit: PendingProposal = {
  id: 'edit',
  kind: 'edit',
  blockId: 'b',
  data: { kind: 'markdown', markdown: 'new' },
  size: { width: 250, height: 90 },
  scale: 1,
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
const CLEAN = typedResult('clean', rect(100, 100, 200, 60));
const replace: PendingProposal = {
  id: 'replace',
  kind: 'replace',
  ...CLEAN,
  target: [{ id: 'line', x: LINE.x, y: LINE.y }],
  showsOriginal: false,
};
const newDocument: PendingProposal = {
  id: 'document',
  kind: 'document',
  style: 'typed',
  title: 'Summary',
  sections: [{ title: 'Rules', markdown: '$x$' }],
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

describe('handwritten results', () => {
  const parts = [
    stroke('part-1', rect(400, 100, 20, 30)),
    stroke('part-2', rect(430, 100, 20, 30)),
  ];
  const written: PendingProposal = { id: 'ink', kind: 'add', data: CLEAN.data, elements: parts };

  it('are accepted as plain strokes in one undo step', () => {
    addPending(DOC, written);
    expect(ghosts()).toEqual([{ proposalId: 'ink', elements: parts, replacesIds: [] }]);
    acceptPending(DOC);
    expect(scene().order).toEqual(['line', 'b', 'part-1', 'part-2']);
    canvas.store.getState().undo();
    expect(scene()).toEqual(initial);
    expect(canvas.store.getState().canUndo).toBe(false);
  });

  it('do not disturb the canvas again when the user goes on writing', () => {
    addPending(DOC, written);
    addPending(DOC, edit);
    const before = ghosts();
    const next = stroke('next', rect(600, 600, 20, 30));
    canvas.store.getState().execute(new AddElementsCommand([next]));
    expect(ghosts()).toBe(before);
  });
});

describe('taking back', () => {
  it('removes what the AI does differently, and leaves the rest', () => {
    addPending(DOC, add);
    addPending(DOC, mark);
    addPending(DOC, { ...add, id: 'again' }, ['add']);
    expect(getSession(DOC).pending.map(({ id }) => id)).toEqual(['mark', 'again']);
    takeBackPending(DOC, ['mark']);
    expect(ghosts().map(({ proposalId }) => proposalId)).toEqual(['again']);
  });
});

describe('replacements', () => {
  const move = (x: number, y: number) =>
    canvas.store
      .getState()
      .execute(UpdateElementsCommand.fromScene(scene(), [stroke('line', { ...LINE, x, y })]));

  it('fade the original, and remove it in the same undo step that adds the clean version', () => {
    addPending(DOC, replace);
    expect(ghosts()).toEqual([
      { proposalId: 'replace', elements: CLEAN.elements, replacesIds: ['line'] },
    ]);
    acceptPending(DOC, 'replace');
    expect(scene().order).toEqual(['b', 'clean']);

    canvas.store.getState().undo();
    expect(scene()).toEqual(initial);
    expect(canvas.store.getState().canUndo).toBe(false);
  });

  it('can be compared with the original', () => {
    addPending(DOC, replace);
    toggleOriginal(DOC, 'replace');
    expect(ghosts()).toMatchObject([
      { elements: [], replacesIds: [], area: rect(100, 100, 200, 60) },
    ]);
    toggleOriginal(DOC, 'replace');
    expect(ghosts()[0]?.elements).toHaveLength(1);
  });

  it('follow an original that the user moves', () => {
    addPending(DOC, replace);
    move(160, 90);
    acceptPending(DOC);
    expect(scene().elements['clean']).toMatchObject({ x: 160, y: 90 });
  });

  it('are still an answer when the original is gone', () => {
    addPending(DOC, replace);
    removeByUser('line');
    acceptPending(DOC);
    expect(scene().order).toEqual(['b', 'clean']);
  });

  it('take the place of an earlier one for the same work', () => {
    addPending(DOC, replace);
    addPending(DOC, { ...replace, id: 'replace-2' });
    expect(getSession(DOC).pending.map(({ id }) => id)).toEqual(['replace-2']);
  });
});

describe('new documents', () => {
  const create = vi.fn<CreateDocument>();

  beforeEach(() => {
    create.mockReset().mockResolvedValue(true);
    setDocumentCreator(create);
  });

  it('wait among the other changes without a ghost', () => {
    addPending(DOC, newDocument);
    addPending(DOC, add);
    expect(getSession(DOC).pending).toHaveLength(2);
    expect(ghosts()).toHaveLength(1);
  });

  it('are created together with the changes on the canvas', async () => {
    addPending(DOC, add);
    addPending(DOC, newDocument);
    await acceptPending(DOC);
    expect(scene().order).toContain('new');
    expect(create.mock.calls).toEqual([
      [
        { style: 'typed', title: 'Summary', sections: [{ title: 'Rules', markdown: '$x$' }] },
        { documentId: DOC, isAutomatic: false },
      ],
    ]);
    expect(getSession(DOC).pending).toEqual([]);
  });

  it('are created once, even with two taps', async () => {
    addPending(DOC, newDocument);
    await Promise.all([acceptPending(DOC, 'document'), acceptPending(DOC, 'document')]);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('stay when creating them fails', async () => {
    create.mockResolvedValue(false);
    addPending(DOC, newDocument);
    await acceptPending(DOC);
    expect(getSession(DOC).pending).toEqual([newDocument]);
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

describe('moves', () => {
  const moveProposal: PendingProposal = {
    id: 'move-1',
    kind: 'move',
    elements: [stroke('line', rect(450, 300, 200, 30))],
    target: [{ id: 'line', x: LINE.x, y: LINE.y }],
  };

  it('uses synthetic ghost ids, fades the original, updates in place, and undoes in one step', () => {
    addPending(DOC, moveProposal);
    expect(ghosts()).toEqual([
      {
        proposalId: 'move-1',
        elements: [stroke('line#move', rect(450, 300, 200, 30))],
        replacesIds: ['line'],
      },
    ]);
    expect(scene().elements['line']).toMatchObject(LINE);

    acceptPending(DOC, 'move-1');
    expect(scene().order).toEqual(['line', 'b']);
    expect(scene().elements['line']).toMatchObject({ x: 450, y: 300 });
    expect(ghosts()).toEqual([]);

    canvas.store.getState().undo();
    expect(scene().elements['line']).toMatchObject(LINE);
  });

  it('keeps the element in place when rejected', () => {
    addPending(DOC, moveProposal);
    rejectPending(DOC, 'move-1');
    expect(scene().elements['line']).toMatchObject(LINE);
    expect(ghosts()).toEqual([]);
  });

  it('becomes obsolete if the moved element is deleted', () => {
    addPending(DOC, moveProposal);
    removeByUser('line');
    expect(getSession(DOC).pending).toEqual([]);
    expect(ghosts()).toEqual([]);
  });

  it('pulls in a prerequisite pending move when accepting a targeted overlay add alone', () => {
    const move: PendingProposal = {
      id: 'move-line',
      kind: 'move',
      elements: [stroke('line', rect(LINE.x + 50, LINE.y + 30, LINE.width, LINE.height))],
      target: [{ id: 'line', x: LINE.x, y: LINE.y }],
    };
    const overlay: PendingProposal = {
      id: 'add-overlay',
      kind: 'add',
      data: { kind: 'markdown', markdown: '' },
      elements: [stroke('ov-1', rect(LINE.x + 20, LINE.y + 10, 40, 20))],
      target: [{ id: 'line', x: LINE.x, y: LINE.y }],
      isDrawing: true,
    };
    addPending(DOC, move);
    addPending(DOC, overlay);

    acceptPending(DOC, 'add-overlay');
    expect(scene().elements['line']).toMatchObject({ x: LINE.x + 50, y: LINE.y + 30 });
    expect(scene().elements['ov-1']).toMatchObject({ x: LINE.x + 70, y: LINE.y + 40 });
    expect(getSession(DOC).pending).toEqual([]);
  });

  it('does not pull in an earlier erase when accepting a mark or overlay targeting the same element', () => {
    const erase: PendingProposal = {
      id: 'erase-line',
      kind: 'erase',
      elementIds: ['line'],
    };
    const mark: PendingProposal = {
      id: 'mark-line',
      kind: 'mark',
      element: {
        id: 'm-1',
        type: 'annotation',
        author: 'ai',
        createdAt: 0,
        style: 'circle',
        color: 'ink.red',
        x: LINE.x,
        y: LINE.y,
        width: LINE.width,
        height: LINE.height,
        scale: 1,
      },
      target: [{ id: 'line', x: LINE.x, y: LINE.y }],
    };
    addPending(DOC, erase);
    addPending(DOC, mark);

    acceptPending(DOC, 'mark-line');
    expect(scene().elements['line']).toMatchObject(LINE);
    expect(scene().elements['m-1']).toBeDefined();
    expect(getSession(DOC).pending.map((p) => p.id)).toEqual(['erase-line']);
  });

  it('defers automatic acceptance when an overlay depends on an unconfirmed pending move', () => {
    const move: PendingProposal = {
      id: 'move-line',
      kind: 'move',
      elements: [stroke('line', rect(LINE.x + 50, LINE.y + 30, LINE.width, LINE.height))],
      target: [{ id: 'line', x: LINE.x, y: LINE.y }],
    };
    const overlay: PendingProposal = {
      id: 'add-overlay',
      kind: 'add',
      data: { kind: 'markdown', markdown: '' },
      elements: [stroke('ov-1', rect(LINE.x + 20, LINE.y + 10, 40, 20))],
      target: [{ id: 'line', x: LINE.x, y: LINE.y }],
      isDrawing: true,
    };
    addPending(DOC, move);
    addPending(DOC, overlay);

    acceptPending(DOC, 'add-overlay', { isAutomatic: true });
    expect(scene().elements['line']).toMatchObject(LINE);
    expect(scene().elements['ov-1']).toBeUndefined();
    expect(getSession(DOC).pending.map((p) => p.id)).toEqual(['move-line', 'add-overlay']);

    acceptPending(DOC, 'add-overlay');
    expect(scene().elements['line']).toMatchObject({ x: LINE.x + 50, y: LINE.y + 30 });
    expect(scene().elements['ov-1']).toMatchObject({ x: LINE.x + 70, y: LINE.y + 40 });
    expect(getSession(DOC).pending).toEqual([]);
  });
});
