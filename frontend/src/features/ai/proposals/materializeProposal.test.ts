import { describe, expect, it } from 'vitest';
import {
  rectContainsRect,
  rectDistance,
  rectsIntersect,
  type Rect,
  type SceneData,
} from '@/features/canvas';
import type { Anchor, CanvasProposal } from '../protocol';
import { block, contextWith, page, rect, sceneOf, stroke } from '../testing/fixtures';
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
  return { id, kind: 'write', markdown: 'x', anchor, placement: 'right', width: 'medium' };
}

function materialize(
  proposal: CanvasProposal,
  current: SceneData = scene,
  pending: PendingProposal[] = [],
  size = SIZE,
) {
  const lookAround = () => ({ scene: current, viewport, zoom: 1, pending });
  return materializeProposal(proposal, context, lookAround, async () => size);
}

async function materializeBlock(...args: Parameters<typeof materialize>): Promise<Rect> {
  const pending = await materialize(...args);
  if (pending?.kind !== 'add') throw new Error('Expected a new block');
  return pending.element;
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
    const areas = pending.flatMap((item) => (item.kind === 'add' ? [item.element] : []));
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
    const pending = await materializeProposal(
      { ...write({ regionId: 'ink-1' }), placement: 'below' } as CanvasProposal,
      context,
      () => ({ scene: line, viewport, zoom, pending: [] }),
      async () => SIZE,
    );
    const top = pending?.kind === 'add' ? pending.element.y : 0;
    expect((top - (LINE_1.y + LINE_1.height)) * zoom).toBeGreaterThanOrEqual(48);
  });

  it('start inside the view on an empty canvas', async () => {
    const proposal = write({});
    const pending = await materializeProposal(
      proposal,
      contextWith([]),
      () => ({ scene: sceneOf(), viewport, zoom: 1, pending: [] }),
      async () => SIZE,
    );
    expect(pending?.kind === 'add' && rectContainsRect(viewport, pending.element)).toBe(true);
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
    regionIds: ['ink-1', 'ink-2'],
    markdown: 'clean',
  };
  const SMALL = { width: 200, height: 90 };

  async function materializeReplacement(...args: Parameters<typeof materialize>) {
    const pending = await materialize(...args);
    if (pending?.kind !== 'replace') throw new Error('Expected a replacement');
    return pending;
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
    expect(pending).toEqual({ id: 'p', kind: 'erase', elementIds: ['line-1'] });
  });

  it('is dropped when nothing is left to erase', async () => {
    expect(
      await materialize({ id: 'p', kind: 'erase', regionIds: ['ink-1'] }, sceneOf()),
    ).toBeNull();
  });
});
