import { describe, expect, it, vi } from 'vitest';
import {
  rectContainsRect,
  rectDistance,
  rectsIntersect,
  type Rect,
  type SceneData,
  type Size,
} from '@/features/canvas';
import type { Anchor, CanvasProposal } from '../protocol';
import { block, contextWith, page, rect, sceneOf, stroke, typedResult } from '../testing/fixtures';
import type { Writers } from './composeResult';
import { materializeProposal } from './materializeProposal';
import type { PendingProposal } from './PendingProposal';

const viewport = rect(0, 0, 1000, 800);
const SIZE = { width: 200, height: 100 };

const LINE_1 = rect(100, 100, 200, 30);
const LINE_2 = rect(100, 160, 200, 30);
const scene = sceneOf(stroke('line-1', LINE_1), stroke('line-2', LINE_2));
const context = contextWith([
  { id: 'ink-1', bounds: LINE_1, elementIds: ['line-1'] },
  { id: 'ink-2', bounds: LINE_2, elementIds: ['line-2'], selected: true },
]);

function write(anchor: Anchor, id = 'p'): CanvasProposal {
  const style = 'typed';
  return { id, kind: 'write', style, markdown: 'x', anchor, placement: 'right', width: 'medium' };
}

/** Writes one stroke per proposal, as wide as it may be, and remembers how it should look. */
const writeOneStroke = vi.fn<Writers['write']>(async (_data, { letterHeight }, maxWidth) => {
  const size = { width: maxWidth / 2, height: letterHeight };
  return { strokes: [stroke('written', { x: 0, y: 0, ...size })], size };
});

function writersOf(size: Size): Writers {
  return { size: async () => size, write: writeOneStroke };
}

async function materialize(
  proposal: CanvasProposal,
  current: SceneData = scene,
  pending: PendingProposal[] = [],
  size = SIZE,
) {
  const lookAround = () => ({ scene: current, viewport, zoom: 1, pending });
  const result = await materializeProposal(proposal, context, lookAround, writersOf(size));
  return result?.proposal ?? null;
}

async function materializeBlock(...args: Parameters<typeof materialize>): Promise<Rect> {
  const pending = await materialize(...args);
  const element = pending?.kind === 'add' ? pending.elements[0] : null;
  if (!element) throw new Error('Expected a new block');
  return element;
}

describe('new blocks', () => {
  it('land next to their region without covering anything', async () => {
    const placed = await materializeBlock(write({ regionId: 'ink-1' }));
    expect(placed).toMatchObject(SIZE);
    expect(rectDistance(placed, LINE_1)).toBeLessThan(60);
    expect(rectsIntersect(placed, LINE_1) || rectsIntersect(placed, LINE_2)).toBe(false);
  });

  it('never overlap each other when one run writes several', async () => {
    const pending: PendingProposal[] = [];
    for (let i = 0; i < 6; i++) {
      const next = await materialize(write({ regionId: 'ink-1' }, `p${i}`), scene, pending);
      if (next) pending.push(next);
    }
    const areas = pending.flatMap((item) => (item.kind === 'add' ? item.elements : []));
    expect(areas).toHaveLength(6);
    areas.forEach((a, i) => {
      for (const b of areas.slice(i + 1)) expect(rectsIntersect(a, b)).toBe(false);
    });
  });

  it('avoid what the user wrote since the run started', async () => {
    const free = await materializeBlock(write({ regionId: 'ink-1' }));
    const later = sceneOf(...Object.values(scene.elements), stroke('new', free));
    const placed = await materializeBlock(write({ regionId: 'ink-1' }), later);
    expect(rectsIntersect(placed, free)).toBe(false);
  });

  it('follow a region that the user has moved in the meantime', async () => {
    const moved = rect(600, 500, 200, 30);
    const placed = await materializeBlock(
      write({ regionId: 'ink-1' }),
      sceneOf(stroke('line-1', moved)),
    );
    expect(rectDistance(placed, moved)).toBeLessThan(60);
  });

  it.each<[string, Anchor]>([
    ['an unknown region', { regionId: 'nonsense' }],
    ['no anchor at all', {}],
  ])('go next to the selection when there is %s', async (_, anchor) => {
    const placed = await materializeBlock(write(anchor));
    expect(rectDistance(placed, LINE_2)).toBeLessThan(60);
  });

  it.each([1, 0.5])('leave room for the accept button above them at zoom %s', async (zoom) => {
    const line = sceneOf(stroke('line-1', LINE_1));
    const result = await materializeProposal(
      { ...write({ regionId: 'ink-1' }), placement: 'below' } as CanvasProposal,
      context,
      () => ({ scene: line, viewport, zoom, pending: [] }),
      writersOf(SIZE),
    );
    const top = result?.proposal?.kind === 'add' ? (result.proposal.elements[0]?.y ?? 0) : 0;
    expect((top - (LINE_1.y + LINE_1.height)) * zoom).toBeGreaterThanOrEqual(48);
  });

  it('start inside the view on an empty canvas', async () => {
    const proposal = write({});
    const result = await materializeProposal(
      proposal,
      contextWith([]),
      () => ({ scene: sceneOf(), viewport, zoom: 1, pending: [] }),
      writersOf(SIZE),
    );
    const [element] = result?.proposal?.kind === 'add' ? result.proposal.elements : [];
    expect(element && rectContainsRect(viewport, element)).toBe(true);
  });
});

describe('marks', () => {
  const annotate = (target: Anchor, note?: string): CanvasProposal => ({
    id: 'p',
    kind: 'annotate',
    style: 'circle',
    target,
    note,
  });

  it('snap a rough box to the writing it is meant for', async () => {
    const roughBox = rect(110, 152, 185, 45);
    const pending = await materialize(annotate({ regionId: 'ink-2', rect: roughBox }));
    expect(pending).toMatchObject({ kind: 'mark', element: LINE_2, target: [{ id: 'line-2' }] });
  });

  it('put the note where it covers neither the target nor other writing', async () => {
    const pending = await materialize(annotate({ regionId: 'ink-1' }, 'Sign error'));
    if (pending?.kind !== 'mark') throw new Error('Expected a mark');
    const { x, y, noteOffset } = pending.element;
    const note = rect(x + (noteOffset?.x ?? 0), y + (noteOffset?.y ?? 0), 80, 20);
    expect(rectsIntersect(note, LINE_1) || rectsIntersect(note, LINE_2)).toBe(false);
  });

  it('keep their note next to them, even where the visible area ends', async () => {
    const line = rect(780, 100, 200, 30);
    const pending = await materialize(
      annotate({ regionId: 'ink-1' }, 'Missing $2x$: the derivative of $x^2$'),
      sceneOf(stroke('line-1', line), stroke('line-2', rect(780, 170, 200, 30))),
    );
    if (pending?.kind !== 'mark') throw new Error('Expected a mark');
    const { x = 0, y = 0 } = pending.element.noteOffset ?? {};
    expect(x).toBeGreaterThan(line.width);
    expect(x).toBeLessThan(line.width + 60);
    expect(Math.abs(y)).toBeLessThan(30);
  });

  it('are dropped when their target is unknown', async () => {
    expect(await materialize(annotate({ regionId: 'nonsense' }))).toBeNull();
  });
});

describe('edits', () => {
  const edit: CanvasProposal = { id: 'p', kind: 'edit', blockId: 'b', markdown: 'new' };
  const old = block('b', rect(100, 300, 200, 40));

  it('keep the position and title of the block', async () => {
    const titled = { ...old, data: { ...old.data, title: 'Result' } };
    expect(await materialize(edit, sceneOf(titled))).toMatchObject({
      kind: 'edit',
      blockId: 'b',
      offset: { x: 0, y: 0 },
      size: SIZE,
      data: { kind: 'markdown', markdown: 'new', title: 'Result' },
    });
  });

  it('give the block a new title when they come with one', async () => {
    const titled = { ...old, data: { ...old.data, title: 'Result' } };
    const pending = await materialize({ ...edit, title: 'New result' }, sceneOf(titled));
    expect(pending).toMatchObject({ kind: 'edit', data: { title: 'New result' } });
  });

  it('move the block when its new version would cover something', async () => {
    const below = stroke('below', rect(100, 360, 200, 30));
    const pending = await materialize(edit, sceneOf(old, below));
    if (pending?.kind !== 'edit') throw new Error('Expected an edit');
    expect(rectsIntersect(pending.replacement, below)).toBe(false);
  });

  it('become new blocks when the block is gone', async () => {
    expect(await materialize(edit)).toMatchObject({ kind: 'add' });
  });
});

describe('replacements', () => {
  const replace: CanvasProposal = {
    id: 'p',
    kind: 'replace',
    style: 'typed',
    regionIds: ['ink-1', 'ink-2'],
    markdown: 'clean',
  };
  const SMALL = { width: 200, height: 90 };

  async function materializeReplacement(...args: Parameters<typeof materialize>) {
    const pending = await materialize(...args);
    const element = pending?.kind === 'replace' ? pending.elements[0] : null;
    if (pending?.kind !== 'replace' || !element) throw new Error('Expected a replacement');
    return { ...pending, element };
  }

  it('go where the original is and remember all of it', async () => {
    const { element, target } = await materializeReplacement(replace, scene, [], SMALL);
    expect(element).toMatchObject({ x: 100, y: 100, ...SMALL });
    expect(target.map(({ id }) => id)).toEqual(['line-1', 'line-2']);
  });

  it('go as close as possible when they need more room than there is', async () => {
    const next = stroke('next', rect(100, 200, 200, 30));
    const { element } = await materializeReplacement(
      replace,
      sceneOf(...Object.values(scene.elements), next),
      [],
      { width: 200, height: 160 },
    );
    expect(rectsIntersect(element, next)).toBe(false);
    expect(rectDistance(element, rect(100, 100, 200, 90))).toBeLessThan(40);
  });

  it('do not cover what lies between the pieces of the original', async () => {
    const drawing = stroke('drawing', rect(120, 130, 100, 30));
    const { element } = await materializeReplacement(
      replace,
      sceneOf(...Object.values(scene.elements), drawing),
      [],
      SMALL,
    );
    expect(rectsIntersect(element, drawing)).toBe(false);
  });

  it('stay on a PDF page unless they would hide more of its print', async () => {
    const sheet = page('page', rect(0, 0, 800, 1000));
    const onPage = sceneOf(sheet, ...Object.values(scene.elements));
    const fitting = await materializeReplacement(replace, onPage, [], SMALL);
    expect(fitting.element).toMatchObject({ x: 100, y: 100 });
    const large = await materializeReplacement(replace, onPage, [], { width: 200, height: 300 });
    expect(rectsIntersect(large.element, sheet)).toBe(false);
  });

  it('take the place of an earlier proposal for the same work', async () => {
    const first = await materializeReplacement(replace, scene, [], SMALL);
    const second = await materializeReplacement(replace, scene, [first], SMALL);
    expect(second.element).toMatchObject({ x: 100, y: 100 });
  });

  it('become new blocks when the original is gone', async () => {
    expect(await materialize(replace, sceneOf())).toMatchObject({ kind: 'add' });
  });
});

describe('erasing', () => {
  it('covers all strokes of a region, but never PDF pages', async () => {
    const withPage = sceneOf(page('page', rect(0, 0, 800, 1000)), stroke('line-1', LINE_1));
    const pageContext = contextWith([
      { id: 'ink-1', bounds: LINE_1, elementIds: ['line-1'] },
      { id: 'page', bounds: rect(0, 0, 800, 1000), elementIds: ['page'] },
    ]);
    const pending = await materializeProposal(
      { id: 'p', kind: 'erase', regionIds: ['page', 'ink-1'] },
      pageContext,
      () => ({ scene: withPage, viewport, zoom: 1, pending: [] }),
    );
    expect(pending?.proposal).toEqual({ id: 'p', kind: 'erase', elementIds: ['line-1'] });
  });

  it('is dropped when nothing is left to erase', async () => {
    expect(
      await materialize({ id: 'p', kind: 'erase', regionIds: ['ink-1'] }, sceneOf()),
    ).toBeNull();
  });
});

describe('results by hand', () => {
  const byHand = { ...write({ regionId: 'ink-1' }), style: 'handwriting' } as CanvasProposal;

  it('are strokes that belong together, next to the work and in its style', async () => {
    const blue = { ...stroke('line-1', LINE_1), color: 'ink.blue', size: 4 };
    const pending = await materialize(byHand, sceneOf(blue));
    if (pending?.kind !== 'add') throw new Error('Expected new strokes');
    const [element] = pending.elements;
    expect(element).toMatchObject({ type: 'stroke', author: 'ai', groupId: expect.any(String) });
    expect(element && rectDistance(element, LINE_1)).toBeLessThan(60);
    expect(writeOneStroke.mock.lastCall?.[1]).toEqual({
      color: 'ink.blue',
      size: 4,
      letterHeight: LINE_1.height,
    });
  });

  it('are written smaller when they would not fit on the screen', async () => {
    writeOneStroke.mockClear();
    const tall = 1360;
    writeOneStroke.mockResolvedValueOnce({
      strokes: [stroke('long', rect(0, 0, 400, tall))],
      size: { width: 400, height: tall },
    });
    await materialize(byHand);
    const heights = writeOneStroke.mock.calls.map(([, style]) => style.letterHeight);
    expect(heights).toEqual([30, 15]);
  });

  it('are typeset when they cannot be written by hand', async () => {
    writeOneStroke.mockResolvedValueOnce({ strokes: [], size: { width: 0, height: 0 } });
    expect(await materialize(byHand)).toMatchObject({ elements: [{ type: 'block', ...SIZE }] });
  });
});

describe('proposals about pending results', () => {
  const typed = typedResult('typed', rect(400, 100, 200, 100));
  const waiting: PendingProposal = {
    id: 'earlier',
    kind: 'add',
    ...typed,
    data: { ...typed.data, title: 'Subsets' },
  };
  const aware = contextWith([
    { id: 'ink-1', bounds: LINE_1, elementIds: ['line-1'] },
    {
      id: 'typed',
      kind: 'block',
      bounds: rect(400, 100, 200, 100),
      elementIds: ['typed'],
      proposalId: 'earlier',
    },
  ]);
  const react = (
    proposal: CanvasProposal,
    pending: PendingProposal[] = [waiting],
    current: SceneData = scene,
  ) =>
    materializeProposal(
      proposal,
      aware,
      () => ({ scene: current, viewport, zoom: 1, pending }),
      writersOf(SIZE),
    );
  const erase: CanvasProposal = { id: 'p', kind: 'erase', regionIds: ['typed'] };
  const redo: CanvasProposal = {
    id: 'p',
    kind: 'replace',
    style: 'handwriting',
    regionIds: ['typed'],
    markdown: 'x',
  };

  it('take them back without asking', async () => {
    expect(await react(erase)).toEqual({ proposal: null, takesBack: ['earlier'] });
  });

  it('ask before erasing one that the user has accepted in the meantime', async () => {
    const accepted = sceneOf(block('typed', rect(400, 100, 200, 100)));
    expect(await react(erase, [], accepted)).toEqual({
      proposal: { id: 'p', kind: 'erase', elementIds: ['typed'] },
      takesBack: [],
    });
  });

  it('put a new version in their place', async () => {
    const result = await react(redo);
    expect(result).toMatchObject({
      proposal: { kind: 'add', elements: [{ type: 'stroke', x: 400, y: 100 }] },
      takesBack: ['earlier'],
    });
  });

  it('still replace the original of a clean version that is done again', async () => {
    const target = [{ id: 'line-1', x: LINE_1.x, y: LINE_1.y }];
    const clean: PendingProposal = {
      id: 'earlier',
      kind: 'replace',
      ...typed,
      target,
      showsOriginal: false,
    };
    expect(await react(redo, [clean])).toMatchObject({
      proposal: { kind: 'replace', target },
      takesBack: ['earlier'],
    });
  });

  it('take the place of an earlier version with the same title', async () => {
    const again = { ...write({ regionId: 'ink-1' }), title: 'Subsets' } as CanvasProposal;
    expect(await react(again)).toMatchObject({
      proposal: { elements: [{ x: expect.any(Number) }] },
      takesBack: ['earlier'],
    });
    const sameRun = { ...waiting, id: 'of this run' };
    expect((await react(again, [sameRun]))?.takesBack).toEqual([]);
  });
});
