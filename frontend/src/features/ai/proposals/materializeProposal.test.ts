import { describe, expect, it, vi } from 'vitest';
import {
  rectContainsRect,
  rectDistance,
  rectsIntersect,
  type AnnotationElement,
  type ImageElement,
  type Rect,
  type SceneData,
  type Size,
} from '@/features/canvas';
import type { Anchor, CanvasProposal } from '../protocol';
import { block, contextWith, page, rect, sceneOf, stroke, typedResult } from '../testing/fixtures';
import type { Writers } from './composeResult';
import { materializeProposal } from './materializeProposal';
import type { PendingProposal } from './PendingProposal';
import { pendingRegions } from '../context/pendingRegions';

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

  it('never go beyond the corner of the paper', async () => {
    const corner = { x: 90, y: 90 };
    const line = sceneOf(stroke('line-1', LINE_1));
    for (const placement of ['left', 'above', 'auto'] as const) {
      const proposal = { ...write({ regionId: 'ink-1' }), placement } as CanvasProposal;
      const surroundings = { scene: line, viewport, zoom: 1, pending: [], corner };
      const result = await materializeProposal(
        proposal,
        context,
        () => surroundings,
        writersOf(SIZE),
      );
      const [element] = result?.proposal?.kind === 'add' ? result.proposal.elements : [];
      expect(element?.x).toBeGreaterThanOrEqual(corner.x);
      expect(element?.y).toBeGreaterThanOrEqual(corner.y);
    }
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

  it('honors proposal color and defaults to ink.ai when omitted', async () => {
    const red = await materialize({
      id: 'p-red',
      kind: 'annotate',
      style: 'circle',
      target: { regionId: 'ink-1' },
      color: 'red',
    });
    expect(red).toMatchObject({ kind: 'mark', element: { color: 'ink.red' } });

    const fallback = await materialize(annotate({ regionId: 'ink-1' }));
    expect(fallback).toMatchObject({ kind: 'mark', element: { color: 'ink.ai' } });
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

  it('stays in place on a PDF page instead of evicting the replacement off the page', async () => {
    const sheet = page('page', rect(0, 0, 800, 1000));
    const onPage = sceneOf(sheet, ...Object.values(scene.elements));
    const fitting = await materializeReplacement(replace, onPage, [], SMALL);
    expect(fitting.element).toMatchObject({ x: 100, y: 100 });
    const large = await materializeReplacement(replace, onPage, [], { width: 200, height: 300 });
    expect(large.element).toMatchObject({ x: 100, y: 100 });
    expect(rectsIntersect(large.element, sheet)).toBe(true);
  });

  it('take the place of an earlier proposal for the same work', async () => {
    const first = await materializeReplacement(replace, scene, [], SMALL);
    const second = await materializeReplacement(replace, scene, [first], SMALL);
    expect(second.element).toMatchObject({ x: 100, y: 100 });
  });

  it('become new blocks when the original is gone', async () => {
    expect(await materialize(replace, sceneOf())).toMatchObject({ kind: 'add' });
  });

  it('places an L-shaped replacement in the vacated area instead of dropping below everything', async () => {
    const equations = stroke('eq', rect(100, 100, 180, 180));
    const matrixTopRight = stroke('m1', rect(360, 100, 260, 180));
    const matrixBottom = stroke('m2', rect(100, 340, 520, 180));
    const lScene = sceneOf(equations, matrixTopRight, matrixBottom);
    const lContext = contextWith([
      { id: 'ink-1', bounds: rect(100, 100, 180, 180), elementIds: ['eq'] },
      { id: 'ink-2', bounds: rect(360, 100, 260, 180), elementIds: ['m1'] },
      { id: 'ink-3', bounds: rect(100, 340, 520, 180), elementIds: ['m2'] },
    ]);
    const union = rect(100, 100, 520, 420);
    const made = await materializeProposal(
      {
        id: 'p-l',
        kind: 'replace',
        style: 'typed',
        regionIds: ['ink-2', 'ink-3'],
        markdown: 'clean matrices',
      },
      lContext,
      () => ({ scene: lScene, viewport, zoom: 1, pending: [] }),
      writersOf({ width: 220, height: 140 }),
    );
    if (made?.proposal?.kind !== 'replace') throw new Error('Expected replace');
    const placed = made.proposal.elements[0]!;
    expect(rectsIntersect(placed, equations)).toBe(false);
    expect(rectsIntersect(placed, union)).toBe(true);
    expect(placed.y).toBeLessThan(union.y + union.height);
  });

  it('keeps huge zoomed-out matrix replacements readable even with smaller hint and tiny notes nearby', async () => {
    const hugeStrokes = Array.from({ length: 8 }, (_, i) => ({
      ...stroke(`big-${i}`, rect(400 + i * 70, 400, 50, 125)),
      size: 6,
      points: [0, 0, 0.5, 25, 125, 0.5, 50, 0, 0.5],
    }));
    const tinyNotes = Array.from({ length: 30 }, (_, i) => ({
      ...stroke(`tiny-${i}`, rect(2000 + (i % 10) * 30, 400 + Math.floor(i / 10) * 35, 16, 25)),
      size: 2.5,
      points: [0, 0, 0.5, 8, 25, 0.5, 16, 0, 0.5],
    }));
    const bigBounds = rect(400, 400, 540, 125);
    const tinyBounds = rect(2000, 400, 290, 95);
    const zScene = sceneOf(...hugeStrokes, ...tinyNotes);
    const zContext = contextWith([
      { id: 'ink-1', bounds: bigBounds, elementIds: hugeStrokes.map((s) => s.id) },
      { id: 'ink-2', bounds: tinyBounds, elementIds: tinyNotes.map((s) => s.id) },
    ]);
    writeOneStroke.mockClear();
    const made = await materializeProposal(
      {
        id: 'p-z',
        kind: 'replace',
        style: 'handwriting',
        regionIds: ['ink-1'],
        markdown: 'A = B',
        size: 'smaller',
      },
      zContext,
      () => ({ scene: zScene, viewport: rect(0, 0, 4000, 2600), zoom: 0.24, pending: [] }),
      writersOf(SIZE),
    );
    if (made?.proposal?.kind !== 'replace') throw new Error('Expected replace');
    expect(made.proposal.letterHeight!).toBeGreaterThan(70);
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
      pressure: expect.closeTo(0.5, 1),

      letterHeight: 22,
    });
  });

  it.each([
    ['keep the size of the letters around them, however long they are', 400, 4000, [22]],
    ['are written a little smaller when they are too wide for the screen', 1000, 200, [22, 18.7]],
  ])('%s', async (_, width, height, expected) => {
    writeOneStroke.mockClear();
    writeOneStroke.mockResolvedValueOnce({
      strokes: [stroke('large', rect(0, 0, width, height))],
      size: { width, height },
    });
    await materialize(byHand);
    const heights = writeOneStroke.mock.calls.map(([, style]) => style.letterHeight);
    expect(heights).toEqual(expected);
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

describe('inside placement and moving', () => {
  const BOX = rect(100, 100, 400, 220);
  function wallStroke(id: string, x1: number, y1: number, x2: number, y2: number) {
    const minX = Math.min(x1, x2);
    const minY = Math.min(y1, y2);
    const points = Array.from({ length: 11 }, (_, i) => [
      x1 + ((x2 - x1) * i) / 10 - minX,
      y1 + ((y2 - y1) * i) / 10 - minY,
      0.5,
    ]).flat();
    return {
      ...stroke(
        id,
        rect(minX, minY, Math.max(1, Math.abs(x2 - x1)), Math.max(1, Math.abs(y2 - y1))),
      ),
      size: 4,
      points,
    };
  }
  const boxScene = sceneOf(
    wallStroke('top', 100, 100, 500, 100),
    wallStroke('right', 500, 100, 500, 320),
    wallStroke('bottom', 100, 290, 500, 320),
    wallStroke('left', 100, 100, 100, 290),
    {
      ...stroke('poem-1', rect(560, 120, 220, 40)),
      groupId: 'poem-g',
      size: 4,
      points: [0, 0, 0.25, 100, 20, 0.8, 220, 40, 0.4],
    },
    {
      ...stroke('poem-2', rect(560, 180, 220, 40)),
      groupId: 'poem-g',
      size: 4,
      points: [0, 0, 0.3, 120, 20, 0.9, 220, 40, 0.5],
    },
  );
  const boxContext = contextWith([
    {
      id: 'ink-1',
      bounds: BOX,
      elementIds: ['top', 'right', 'bottom', 'left'],
    },
    {
      id: 'ink-2',
      bounds: rect(560, 120, 220, 100),
      elementIds: ['poem-1', 'poem-2'],
    },
  ]);

  it('places handwritten and typed content strictly inside a drawn rectangle', async () => {
    writeOneStroke.mockReset();
    writeOneStroke.mockImplementationOnce(async () => ({
      strokes: [stroke('big', rect(0, 0, 500, 260))],
      size: { width: 500, height: 260 },
    }));
    writeOneStroke.mockImplementationOnce(async () => ({
      strokes: [stroke('fit', rect(0, 0, 240, 100))],
      size: { width: 240, height: 100 },
    }));
    const insideHand = await materializeProposal(
      {
        id: 'p-hand',
        kind: 'write',
        style: 'handwriting',
        markdown: 'A small poem',
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
        width: 'medium',
      },
      boxContext,
      () => ({ scene: boxScene, viewport, zoom: 1, pending: [] }),
      writersOf({ width: 200, height: 80 }),
    );
    expect(insideHand?.proposal?.kind).toBe('add');
    if (insideHand?.proposal?.kind === 'add') {
      const el = insideHand.proposal.elements[0]!;
      expect(el.x).toBeGreaterThan(BOX.x);
      expect(el.y).toBeGreaterThan(BOX.y);
      expect(el.x + el.width).toBeLessThan(BOX.x + BOX.width);

      expect(el.y + el.height).toBeLessThan(300);
    }

    expect(writeOneStroke).toHaveBeenCalledTimes(2);
    expect(writeOneStroke.mock.calls[1]![1].letterHeight).toBeLessThan(
      writeOneStroke.mock.calls[0]![1].letterHeight,
    );

    const insideTyped = await materializeProposal(
      {
        id: 'p-typed',
        kind: 'write',
        style: 'typed',
        markdown: 'Typed note',
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
        width: 'wide',
      },
      boxContext,
      () => ({ scene: boxScene, viewport, zoom: 1, pending: [] }),
      writersOf({ width: 200, height: 80 }),
    );
    if (insideTyped?.proposal?.kind !== 'add') throw new Error('Expected add');
    const typedEl = insideTyped.proposal.elements[0]!;
    expect(rectContainsRect(BOX, typedEl)).toBe(true);
  });

  it('places content inside a free pixel box with no regionId', async () => {
    const freeBox = rect(600, 400, 260, 140);
    const result = await materializeProposal(
      {
        id: 'p-free',
        kind: 'write',
        style: 'typed',
        markdown: 'Here',
        anchor: { rect: freeBox },
        placement: 'inside',
        width: 'narrow',
      },
      boxContext,
      () => ({ scene: boxScene, viewport, zoom: 1, pending: [] }),
      writersOf({ width: 140, height: 60 }),
    );
    if (result?.proposal?.kind !== 'add') throw new Error('Expected add');
    expect(rectContainsRect(freeBox, result.proposal.elements[0]!)).toBe(true);
  });

  it('moves accepted strokes inside a tighter box while preserving pressure and groupId', async () => {
    const tightBox = rect(100, 100, 180, 100);
    const tightScene = sceneOf(
      wallStroke('t', 100, 100, 280, 100),
      wallStroke('r', 280, 100, 280, 200),
      wallStroke('b', 100, 200, 280, 200),
      wallStroke('l', 100, 100, 100, 200),
      boxScene.elements['poem-1']!,
      boxScene.elements['poem-2']!,
    );
    const tightContext = contextWith([
      { id: 'frame-1', kind: 'frame', bounds: tightBox, elementIds: ['t', 'r', 'b', 'l'] },
      { id: 'ink-2', bounds: rect(560, 120, 220, 100), elementIds: ['poem-1', 'poem-2'] },
    ]);
    const result = await materializeProposal(
      {
        id: 'm1',
        kind: 'move',
        regionIds: ['ink-2'],
        anchor: { regionId: 'frame-1' },
        placement: 'inside',
      },
      tightContext,
      () => ({ scene: tightScene, viewport, zoom: 1, pending: [] }),
      writersOf(SIZE),
    );
    if (result?.proposal?.kind !== 'move') throw new Error('Expected move');
    expect(result.takesBack).toEqual([]);
    expect(result.proposal.target.map((t) => t.id)).toEqual(['poem-1', 'poem-2']);
    const [first, second] = result.proposal.elements;
    expect(first?.groupId).toBe('poem-g');
    expect(second?.groupId).toBe('poem-g');
    expect(first?.type).toBe('stroke');
    if (first?.type === 'stroke') {
      expect([first.points[2], first.points[5], first.points[8]]).toEqual([0.25, 0.8, 0.4]);
    }
    expect(rectContainsRect(tightBox, first!)).toBe(true);
    expect(rectContainsRect(tightBox, second!)).toBe(true);
  });

  it('moves a pending add without duplicating it, and retargets a pending move', async () => {
    const waitingAdd: PendingProposal = {
      id: 'pending-add',
      kind: 'add',
      ...typedResult('draft', rect(600, 120, 150, 80)),
    };
    const ctx = contextWith([
      { id: 'frame-1', kind: 'frame', bounds: BOX, elementIds: ['top', 'right', 'bottom', 'left'] },
      {
        id: 'draft',
        kind: 'block',
        bounds: rect(600, 120, 150, 80),
        elementIds: ['draft'],
        proposalId: 'pending-add',
      },
      { id: 'ink-2', bounds: rect(560, 120, 220, 100), elementIds: ['poem-1', 'poem-2'] },
    ]);
    const movedAdd = await materializeProposal(
      {
        id: 'm-add',
        kind: 'move',
        regionIds: ['draft'],
        anchor: { regionId: 'frame-1' },
        placement: 'inside',
      },
      ctx,
      () => ({ scene: boxScene, viewport, zoom: 1, pending: [waitingAdd] }),
      writersOf(SIZE),
    );
    expect(movedAdd?.takesBack).toEqual(['pending-add']);
    expect(movedAdd?.proposal?.kind).toBe('add');
    if (movedAdd?.proposal?.kind === 'add') {
      expect(rectContainsRect(BOX, movedAdd.proposal.elements[0]!)).toBe(true);
    }

    const waitingMove: PendingProposal = {
      id: 'first-move',
      kind: 'move',
      elements: [boxScene.elements['poem-1']!, boxScene.elements['poem-2']!],
      target: [
        { id: 'poem-1', x: 560, y: 120 },
        { id: 'poem-2', x: 560, y: 180 },
      ],
    };
    const ctx2 = contextWith([
      { id: 'frame-1', kind: 'frame', bounds: BOX, elementIds: ['top', 'right', 'bottom', 'left'] },
      {
        id: 'first-move',
        kind: 'ink',
        bounds: rect(560, 120, 220, 100),
        elementIds: ['poem-1#move', 'poem-2#move'],
        proposalId: 'first-move',
      },
    ]);
    const secondMove = await materializeProposal(
      {
        id: 'm-2',
        kind: 'move',
        regionIds: ['first-move'],
        anchor: { regionId: 'frame-1' },
        placement: 'inside',
      },
      ctx2,
      () => ({ scene: boxScene, viewport, zoom: 1, pending: [waitingMove] }),
      writersOf(SIZE),
    );
    expect(secondMove?.takesBack).toEqual(['first-move']);
    expect(secondMove?.proposal?.kind).toBe('move');
    if (secondMove?.proposal?.kind === 'move') {
      expect(secondMove.proposal.target.map((t) => t.id)).toEqual(['poem-1', 'poem-2']);
      expect(rectContainsRect(BOX, secondMove.proposal.elements[0]!)).toBe(true);
    }
  });

  it('replaces accepted strokes and redone pending adds in place when they fit inside a frame', async () => {
    const insidePoem = {
      ...stroke('inner-poem', rect(170, 160, 220, 80)),
      groupId: 'inner-g',
    };
    const enclosedScene = sceneOf(
      wallStroke('top', 100, 100, 500, 100),
      wallStroke('right', 500, 100, 500, 320),
      wallStroke('bottom', 100, 290, 500, 320),
      wallStroke('left', 100, 100, 100, 290),
      insidePoem,
    );
    const enclosedContext = contextWith([
      { id: 'frame-1', kind: 'frame', bounds: BOX, elementIds: ['top', 'right', 'bottom', 'left'] },
      { id: 'ink-2', bounds: rect(170, 160, 220, 80), elementIds: ['inner-poem'] },
    ]);

    writeOneStroke.mockReset();
    writeOneStroke.mockImplementationOnce(async () => ({
      strokes: [stroke('fit', rect(0, 0, 220, 80))],
      size: { width: 220, height: 80 },
    }));

    const replaced = await materializeProposal(
      {
        id: 'rep-1',
        kind: 'replace',
        style: 'handwriting',
        regionIds: ['ink-2'],
        markdown: '\\textcolor{red}{Sun} \\textcolor{blue}{rises}',
      },
      enclosedContext,
      () => ({ scene: enclosedScene, viewport, zoom: 1, pending: [] }),
      writersOf(SIZE),
    );
    if (replaced?.proposal?.kind !== 'replace') throw new Error('Expected replace');
    const replacedEl = replaced.proposal.elements[0]!;
    expect(replacedEl.x).toBeGreaterThan(BOX.x);
    expect(replacedEl.y).toBeGreaterThan(BOX.y);
    expect(replacedEl.x + replacedEl.width).toBeLessThan(BOX.x + BOX.width);
    expect(replacedEl.y + replacedEl.height).toBeLessThan(300);

    const pendingAdd: PendingProposal = {
      id: 'pending-inside',
      kind: 'add',
      data: { kind: 'markdown', markdown: 'old' },
      elements: [stroke('p-stroke', rect(170, 160, 200, 80))],
    };
    const redoCtx = contextWith([
      { id: 'frame-1', kind: 'frame', bounds: BOX, elementIds: ['top', 'right', 'bottom', 'left'] },
      {
        id: 'p-stroke',
        kind: 'ink',
        bounds: rect(170, 160, 200, 80),
        elementIds: ['p-stroke'],
        proposalId: 'pending-inside',
      },
    ]);
    writeOneStroke.mockImplementationOnce(async () => ({
      strokes: [stroke('redone', rect(0, 0, 200, 80))],
      size: { width: 200, height: 80 },
    }));
    const redone = await materializeProposal(
      {
        id: 'rep-2',
        kind: 'replace',
        style: 'handwriting',
        regionIds: ['p-stroke'],
        markdown: 'new',
      },
      redoCtx,
      () => ({
        scene: sceneOf(
          wallStroke('top', 100, 100, 500, 100),
          wallStroke('right', 500, 100, 500, 320),
          wallStroke('bottom', 100, 290, 500, 320),
          wallStroke('left', 100, 100, 100, 290),
        ),
        viewport,
        zoom: 1,
        pending: [pendingAdd],
      }),
      writersOf(SIZE),
    );
    expect(redone?.takesBack).toEqual(['pending-inside']);
    if (redone?.proposal?.kind !== 'add') throw new Error('Expected add');
    expect(rectContainsRect(BOX, redone.proposal.elements[0]!)).toBe(true);
  });

  it('moves a pending replace into a tighter box and beside a region, and keeps a pending edit', async () => {
    const tightBox = rect(100, 100, 180, 100);
    const tightScene = sceneOf(
      wallStroke('t', 100, 100, 280, 100),
      wallStroke('r', 280, 100, 280, 200),
      wallStroke('b', 100, 200, 280, 200),
      wallStroke('l', 100, 100, 100, 200),
      boxScene.elements['poem-1']!,
    );
    const waitingReplace: PendingProposal = {
      id: 'pending-replace',
      kind: 'replace',
      data: { kind: 'markdown', markdown: 'Clean poem' },
      elements: [block('rep-block', rect(560, 120, 220, 100))],
      target: [{ id: 'poem-1', x: 560, y: 120 }],
      showsOriginal: true,
    };
    const ctx = contextWith([
      { id: 'frame-1', kind: 'frame', bounds: tightBox, elementIds: ['t', 'r', 'b', 'l'] },
      {
        id: 'rep-block',
        kind: 'block',
        bounds: rect(560, 120, 220, 100),
        elementIds: ['rep-block'],
        proposalId: 'pending-replace',
      },
    ]);
    const movedTight = await materializeProposal(
      {
        id: 'mr-tight',
        kind: 'move',
        regionIds: ['rep-block'],
        anchor: { regionId: 'frame-1' },
        placement: 'inside',
      },
      ctx,
      () => ({ scene: tightScene, viewport, zoom: 1, pending: [waitingReplace] }),
      writersOf({ width: 120, height: 60 }),
    );
    expect(movedTight?.takesBack).toEqual(['pending-replace']);
    expect(movedTight?.proposal?.kind).toBe('replace');
    if (movedTight?.proposal?.kind === 'replace') {
      expect(movedTight.proposal.target).toEqual([{ id: 'poem-1', x: 560, y: 120 }]);
      expect(rectContainsRect(tightBox, movedTight.proposal.elements[0]!)).toBe(true);
    }

    const movedBeside = await materializeProposal(
      {
        id: 'mr-right',
        kind: 'move',
        regionIds: ['rep-block'],
        anchor: { regionId: 'frame-1' },
        placement: 'right',
      },
      ctx,
      () => ({ scene: tightScene, viewport, zoom: 1, pending: [waitingReplace] }),
      writersOf(SIZE),
    );
    expect(movedBeside?.takesBack).toEqual(['pending-replace']);
    expect(movedBeside?.proposal?.kind).toBe('replace');
    if (movedBeside?.proposal?.kind === 'replace') {
      expect(movedBeside.proposal.elements[0]!.x).toBeGreaterThanOrEqual(
        tightBox.x + tightBox.width,
      );
    }

    const originalBlock = block('b1', rect(560, 120, 150, 80));
    const editedData = { kind: 'markdown' as const, markdown: 'New edited text' };
    const waitingEdit: PendingProposal = {
      id: 'pending-edit',
      kind: 'edit',
      blockId: 'b1',
      data: editedData,
      size: { width: 150, height: 80 },
      scale: 1,
      offset: { x: 0, y: 0 },
      replacement: { ...originalBlock, data: editedData },
    };
    const editCtx = contextWith([
      { id: 'ink-1', bounds: BOX, elementIds: ['top', 'right', 'bottom', 'left'] },
      {
        id: 'b1',
        kind: 'block',
        bounds: rect(560, 120, 150, 80),
        elementIds: ['b1'],
        proposalId: 'pending-edit',
      },
    ]);
    const movedEdit = await materializeProposal(
      {
        id: 'me-1',
        kind: 'move',
        regionIds: ['b1'],
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
      },
      editCtx,
      () => ({
        scene: sceneOf(...Object.values(boxScene.elements), originalBlock),
        viewport,
        zoom: 1,
        pending: [waitingEdit],
      }),
      writersOf(SIZE),
    );
    expect(movedEdit?.takesBack).toEqual(['pending-edit']);
    expect(movedEdit?.proposal?.kind).toBe('edit');
    if (movedEdit?.proposal?.kind === 'edit') {
      expect(movedEdit.proposal.data).toEqual(editedData);
      expect(movedEdit.proposal.replacement.data).toEqual(editedData);
    }
  });

  it('places inside an explicit non-frame sub-box directly without jumping to a walled center cell', async () => {
    const gridScene = sceneOf(
      stroke('v1', rect(200, 100, 4, 300)),
      stroke('v2', rect(300, 100, 4, 300)),
      stroke('h1', rect(100, 200, 300, 4)),
      stroke('h2', rect(100, 300, 300, 4)),
    );
    const gridCtx = contextWith([
      { id: 'ink-1', bounds: rect(100, 100, 300, 300), elementIds: ['v1', 'v2', 'h1', 'h2'] },
    ]);
    const topLeftCell = rect(105, 105, 90, 90);
    const result = await materializeProposal(
      {
        id: 'cell-o',
        kind: 'write',
        style: 'handwriting',
        markdown: 'O',
        anchor: { regionId: 'ink-1', rect: topLeftCell },
        placement: 'inside',
        width: 'narrow',
      },
      gridCtx,
      () => ({ scene: gridScene, viewport, zoom: 1, pending: [] }),
      {
        size: async () => ({ width: 40, height: 40 }),
        write: async () => ({
          strokes: [stroke('o-stroke', rect(0, 0, 40, 40))],
          size: { width: 40, height: 40 },
        }),
      },
    );
    const placed = result?.proposal?.kind === 'add' ? result.proposal.elements[0] : undefined;
    expect(placed).toBeDefined();
    expect(rectContainsRect(topLeftCell, placed!)).toBe(true);
  });

  it('scales strokes by a numeric factor with gently scaled pen thickness', async () => {
    const small = { ...stroke('g1', rect(100, 100, 50, 50)), size: 3 };
    const smallScene = sceneOf(small);
    const smallCtx = contextWith([
      { id: 'ink-1', bounds: rect(100, 100, 50, 50), elementIds: ['g1'] },
    ]);
    const result = await materializeProposal(
      {
        id: 'scale-3x',
        kind: 'move',
        regionIds: ['ink-1'],
        anchor: {},
        placement: 'auto',
        scale: 3,
      },
      smallCtx,
      () => ({ scene: smallScene, viewport, zoom: 1, pending: [] }),
      writersOf(SIZE),
    );
    const moved = result?.proposal?.kind === 'move' ? result.proposal.elements[0] : undefined;
    expect(moved?.type).toBe('stroke');
    if (moved?.type === 'stroke') {
      expect(moved.width).toBeCloseTo(150);
      expect(moved.height).toBeCloseTo(150);
      expect(moved.size).toBeCloseTo(3 * Math.pow(3, 0.55));
    }
  });
});

describe('sketches', () => {
  it('centers a 3x3 grid sketch in an empty viewport with shared groupId', async () => {
    const proposal: CanvasProposal = {
      id: 'sk-1',
      kind: 'sketch',
      style: 'handwriting',
      title: 'Tic-Tac-Toe',
      anchor: {},
      placement: 'auto',
      sketch: {
        width: 300,
        height: 300,
        items: [{ kind: 'grid', rows: 3, cols: 3 }],
      },
    };
    const result = await materializeProposal(
      proposal,
      contextWith([]),
      () => ({ scene: sceneOf(), viewport, zoom: 1, pending: [] }),
      writersOf(SIZE),
    );
    expect(result?.takesBack).toEqual([]);
    expect(result?.proposal?.kind).toBe('add');
    if (result?.proposal?.kind !== 'add') throw new Error('Expected add');
    const elements = result.proposal.elements;
    expect(elements.length).toBe(4);
    const groupId = elements[0]?.groupId;
    expect(groupId).toBeTruthy();
    expect(elements.every((el) => el.type === 'stroke' && el.groupId === groupId)).toBe(true);
    const xs = elements.map((el) => el.x);
    const rights = elements.map((el) => el.x + el.width);
    const centerX = (Math.min(...xs) + Math.max(...rights)) / 2;
    expect(Math.abs(centerX - viewport.width / 2)).toBeLessThan(15);
  });

  it('fits a sketch inside a drawn frame when placement is inside', async () => {
    const frame = rect(100, 100, 300, 200);
    const frameScene = sceneOf(
      stroke('t', rect(100, 100, 300, 4)),
      stroke('b', rect(100, 296, 300, 4)),
      stroke('l', rect(100, 100, 4, 200)),
      stroke('r', rect(396, 100, 4, 200)),
    );
    const frameCtx = contextWith([
      { id: 'ink-1', bounds: frame, elementIds: ['t', 'b', 'l', 'r'] },
    ]);
    const proposal: CanvasProposal = {
      id: 'sk-inside',
      kind: 'sketch',
      style: 'typed',
      anchor: { regionId: 'ink-1' },
      placement: 'inside',
      sketch: {
        width: 200,
        height: 200,
        items: [{ kind: 'circle', cx: 100, cy: 100, rx: 80 }],
      },
    };
    const result = await materializeProposal(
      proposal,
      frameCtx,
      () => ({ scene: frameScene, viewport, zoom: 1, pending: [] }),
      writersOf(SIZE),
    );
    if (result?.proposal?.kind !== 'add') throw new Error('Expected add');
    const [el] = result.proposal.elements;
    expect(el && rectContainsRect(frame, el)).toBe(true);
  });

  it('stores sourceText only on the first stroke of an AI sketch', async () => {
    const proposal: CanvasProposal = {
      id: 'sk-src',
      kind: 'sketch',
      style: 'typed',
      anchor: {},
      placement: 'auto',
      sketch: {
        width: 200,
        height: 200,
        items: [{ kind: 'grid', rows: 3, cols: 3 }],
      },
    };
    const result = await materializeProposal(
      proposal,
      contextWith([]),
      () => ({ scene: sceneOf(), viewport, zoom: 1, pending: [] }),
      writersOf(SIZE),
    );
    if (result?.proposal?.kind !== 'add') throw new Error('Expected add');
    const strokes = result.proposal.elements.filter((el) => el.type === 'stroke');
    expect(strokes.length).toBeGreaterThan(1);
    expect(strokes[0]?.sourceText).toBe('3x3 grid');
    expect(strokes.slice(1).every((el) => el.sourceText === undefined)).toBe(true);
  });

  it('maps overlay sketches 1:1 to world coordinates and tracks anchor target moves', async () => {
    const overlayCtx = {
      ...context,
      images: [{ worldRect: rect(100, 200, 800, 600), widthPx: 400, heightPx: 300 }],
    };
    const made = await materializeProposal(
      {
        id: 'sk-overlay',
        kind: 'sketch',
        style: 'typed',
        anchor: { regionId: 'ink-1' },
        placement: 'overlay',
        sketch: {
          width: 400,
          height: 300,
          coordinateSpace: 'image',
          image: 0,
          items: [{ kind: 'circle', cx: 100, cy: 100, rx: 25, color: 'red' }],
        },
      },
      overlayCtx,
      () => ({ scene, viewport, zoom: 1, pending: [] }),
      writersOf(SIZE),
    );
    expect(made?.proposal?.kind).toBe('add');
    if (made?.proposal?.kind !== 'add') throw new Error('Expected add');
    const [strokeEl] = made.proposal.elements;
    expect(strokeEl!.x + strokeEl!.width / 2).toBeCloseTo(300, 0);
    expect(strokeEl!.y + strokeEl!.height / 2).toBeCloseTo(400, 0);
    expect(made.proposal.target).toEqual([{ id: 'line-1', x: LINE_1.x, y: LINE_1.y }]);
  });
});

describe('move scale outside walled containers', () => {
  it('keeps scale 1 when moving inside a non-walled free box or open region', async () => {
    const aiStroke = {
      ...stroke('ai-sol', rect(600, 400, 220, 120)),
      author: 'ai' as const,
      groupId: 'ai-g',
    };
    const userNote = stroke('user-note', rect(100, 100, 80, 40));
    const scene = sceneOf(aiStroke, userNote);
    const ctx = contextWith([
      { id: 'ink-1', bounds: rect(100, 100, 80, 40), elementIds: ['user-note'], author: 'user' },
      { id: 'ai-1', bounds: rect(600, 400, 220, 120), elementIds: ['ai-sol'], author: 'ai' },
    ]);
    const freeBox = await materializeProposal(
      {
        id: 'm-free',
        kind: 'move',
        regionIds: ['ai-1'],
        anchor: { rect: rect(200, 200, 90, 50) },
        placement: 'inside',
      },
      ctx,
      () => ({ scene, viewport, zoom: 1, pending: [] }),
      writersOf(SIZE),
    );
    if (freeBox?.proposal?.kind !== 'move') throw new Error('Expected move');
    expect(freeBox.proposal.elements[0]?.width).toBe(220);
    expect(freeBox.proposal.elements[0]?.height).toBe(120);

    const openRegion = await materializeProposal(
      {
        id: 'm-open',
        kind: 'move',
        regionIds: ['ai-1'],
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
      },
      ctx,
      () => ({ scene, viewport, zoom: 1, pending: [] }),
      writersOf(SIZE),
    );
    if (openRegion?.proposal?.kind !== 'move') throw new Error('Expected move');
    expect(openRegion.proposal.elements[0]?.width).toBe(220);
    expect(openRegion.proposal.elements[0]?.height).toBe(120);
  });

  it('scales images, annotations, and mixed chunks during AI move_regions', async () => {
    const img: ImageElement = {
      id: 'img-1',
      type: 'image',
      author: 'user',
      createdAt: 0,
      assetId: 'asset-1',
      x: 100,
      y: 100,
      width: 120,
      height: 80,
    };
    const mark: AnnotationElement = {
      id: 'mark-1',
      type: 'annotation',
      author: 'ai',
      createdAt: 0,
      style: 'check',
      color: 'ink.green',
      x: 240,
      y: 100,
      width: 60,
      height: 40,
      scale: 1,
      noteOffset: { x: 80, y: 0 },
    };
    const s = stroke('s-1', rect(100, 190, 80, 30));
    const mixScene = sceneOf(img, mark, s);
    const mixCtx = contextWith([
      { id: 'img-reg', bounds: rect(100, 100, 120, 80), elementIds: ['img-1'] },
      { id: 'mix-reg', bounds: rect(100, 100, 200, 120), elementIds: ['img-1', 'mark-1', 's-1'] },
    ]);

    const imgResized = await materializeProposal(
      {
        id: 'm-img',
        kind: 'move',
        regionIds: ['img-reg'],
        anchor: {},
        placement: 'auto',
        scale: 1.5,
      },
      mixCtx,
      () => ({ scene: mixScene, viewport, zoom: 1, pending: [] }),
      writersOf(SIZE),
    );
    if (imgResized?.proposal?.kind !== 'move') throw new Error('Expected move');
    expect(imgResized.proposal.elements[0]).toMatchObject({ width: 180, height: 120 });

    const mixResized = await materializeProposal(
      {
        id: 'm-mix',
        kind: 'move',
        regionIds: ['mix-reg'],
        anchor: {},
        placement: 'auto',
        scale: 2,
      },
      mixCtx,
      () => ({ scene: mixScene, viewport, zoom: 1, pending: [] }),
      writersOf(SIZE),
    );
    if (mixResized?.proposal?.kind !== 'move') throw new Error('Expected move');
    const byId = Object.fromEntries(mixResized.proposal.elements.map((el) => [el.id, el]));
    expect(byId['img-1']).toMatchObject({ width: 240, height: 160 });
    expect(byId['mark-1']).toMatchObject({
      width: 120,
      height: 80,
      scale: 2,
      noteOffset: { x: 160, y: 0 },
    });
    expect(byId['s-1']).toMatchObject({ width: 160, height: 60 });
  });
});

describe('orphaned annotation cleanup', () => {
  const crossOn = (id: string, target: Rect, locked = false): AnnotationElement => ({
    id,
    type: 'annotation',
    author: 'ai',
    createdAt: 0,
    style: 'cross',
    color: 'ink.red',
    ...target,
    ...(locked ? { locked: true } : {}),
  });

  it('removes overlapping unlocked annotations on erase and replace without touching nearby or locked marks', async () => {
    const cross1 = crossOn('cross-1', LINE_1);
    const crossLocked = crossOn('cross-locked', LINE_1, true);
    const checkOnLine2 = crossOn('check-2', LINE_2);
    const spanningGap = crossOn('span', rect(100, 100, 200, 90));
    const localScene = sceneOf(
      stroke('line-1', LINE_1),
      stroke('line-2', LINE_2),
      cross1,
      crossLocked,
      checkOnLine2,
      spanningGap,
    );
    const localCtx = contextWith([
      { id: 'ink-1', bounds: LINE_1, elementIds: ['line-1'] },
      { id: 'ink-2', bounds: LINE_2, elementIds: ['line-2'] },
    ]);

    const erased = await materializeProposal(
      { id: 'e1', kind: 'erase', regionIds: ['ink-1'] },
      localCtx,
      () => ({ scene: localScene, viewport, zoom: 1, pending: [] }),
    );
    expect(erased?.proposal?.kind).toBe('erase');
    if (erased?.proposal?.kind === 'erase') {
      expect(erased.proposal.elementIds).toContain('line-1');
      expect(erased.proposal.elementIds).toContain('cross-1');
      expect(erased.proposal.elementIds).not.toContain('cross-locked');
      expect(erased.proposal.elementIds).not.toContain('check-2');
      expect(erased.proposal.elementIds).not.toContain('span');
    }

    const erasedBoth = await materializeProposal(
      { id: 'e2', kind: 'erase', regionIds: ['ink-1', 'ink-2'] },
      localCtx,
      () => ({ scene: localScene, viewport, zoom: 1, pending: [] }),
    );
    expect(erasedBoth?.proposal?.kind).toBe('erase');
    if (erasedBoth?.proposal?.kind !== 'erase') throw new Error('Expected erase');
    expect(erasedBoth.proposal.elementIds).toContain('cross-1');
    expect(erasedBoth.proposal.elementIds).toContain('check-2');
    expect(erasedBoth.proposal.elementIds).not.toContain('span');

    const replaced = await materializeProposal(
      {
        id: 'r1',
        kind: 'replace',
        style: 'typed',
        regionIds: ['ink-1'],
        markdown: 'fixed',
      },
      localCtx,
      () => ({ scene: localScene, viewport, zoom: 1, pending: [] }),
      writersOf({ width: 120, height: 40 }),
    );
    if (replaced?.proposal?.kind !== 'replace') throw new Error('Expected replace');
    const replacedIds = replaced.proposal.target.map((t) => t.id);
    expect(replacedIds).toContain('line-1');
    expect(replacedIds).toContain('cross-1');
    expect(replacedIds).not.toContain('cross-locked');
    expect(replacedIds).not.toContain('check-2');
  });

  it('does not rebase an overlay sketch when one of its anchor strokes was deleted', async () => {
    const s1 = stroke('s1', rect(100, 100, 40, 20));
    const s2 = stroke('s2', rect(200, 100, 40, 20));
    const union = rect(100, 100, 140, 20);
    const localCtx = {
      ...contextWith([{ id: 'ink-1', bounds: union, elementIds: ['s1', 's2'] }]),
      images: [
        {
          imageBase64: 'aQ==',
          mediaType: 'image/png' as const,
          worldRect: rect(0, 0, 400, 300),
          widthPx: 400,
          heightPx: 300,
        },
      ],
    };
    const bothScene = sceneOf(s1, s2);
    const deletedScene = sceneOf(s2);
    const sketchProposal: CanvasProposal = {
      id: 'ov-del',
      kind: 'sketch',
      style: 'typed',
      anchor: { regionId: 'ink-1' },
      placement: 'overlay',
      sketch: {
        width: 400,
        height: 300,
        coordinateSpace: 'image',
        items: [{ kind: 'line', x1: 200, y1: 110, x2: 240, y2: 110, color: 'red' }],
      },
    };
    const withBoth = await materializeProposal(
      sketchProposal,
      localCtx,
      () => ({ scene: bothScene, viewport: rect(0, 0, 400, 300), zoom: 1, pending: [] }),
      writersOf(SIZE),
    );
    const withDeleted = await materializeProposal(
      sketchProposal,
      localCtx,
      () => ({ scene: deletedScene, viewport: rect(0, 0, 400, 300), zoom: 1, pending: [] }),
      writersOf(SIZE),
    );
    if (withBoth?.proposal?.kind !== 'add' || withDeleted?.proposal?.kind !== 'add') {
      throw new Error('Expected overlay adds');
    }
    expect(withDeleted.proposal.elements[0]?.x).toBeCloseTo(withBoth.proposal.elements[0]!.x, 1);
  });

  it('places oversized moved drawings and rejected inside fits outside the frame', async () => {
    const walls = [
      stroke('wt', rect(100, 100, 200, 4)),
      stroke('wb', rect(100, 200, 200, 4)),
      stroke('wl', rect(100, 100, 4, 104)),
      stroke('wr', rect(296, 100, 4, 104)),
    ];
    const frameBounds = rect(100, 100, 200, 104);
    const pendingDrawing: PendingProposal = {
      id: 'draw-big',
      kind: 'add',
      data: { kind: 'markdown', markdown: '' },
      elements: [stroke('big-d', rect(400, 100, 2000, 1000))],
      isDrawing: true,
    };
    const pendingTyped: PendingProposal = {
      id: 'typed-big',
      kind: 'add',
      ...typedResult('big-t', rect(400, 100, 312, 195), 'too big to fit'),
    };
    const localScene = sceneOf(...walls);
    const localCtx = contextWith([
      {
        id: 'frame-1',
        kind: 'frame',
        bounds: frameBounds,
        elementIds: walls.map((w) => w.id),
      },
      {
        id: 'pending-1',
        bounds: rect(400, 100, 2000, 1000),
        elementIds: [],
        proposalId: 'draw-big',
      },
      {
        id: 'pending-2',
        bounds: rect(400, 100, 312, 195),
        elementIds: [],
        proposalId: 'typed-big',
      },
    ]);

    const movedDrawing = await materializeProposal(
      {
        id: 'mv-draw',
        kind: 'move',
        regionIds: ['pending-1'],
        anchor: { regionId: 'frame-1' },
        placement: 'inside',
        size: 'fill',
      },
      localCtx,
      () => ({
        scene: localScene,
        viewport: rect(0, 0, 2600, 1400),
        zoom: 1,
        pending: [pendingDrawing],
      }),
      writersOf({ width: 312, height: 195 }),
    );
    if (movedDrawing?.proposal?.kind !== 'add') throw new Error('Expected moved drawing add');
    expect(rectsIntersect(movedDrawing.proposal.elements[0]!, frameBounds)).toBe(false);

    const movedTyped = await materializeProposal(
      {
        id: 'mv-typed',
        kind: 'move',
        regionIds: ['pending-2'],
        anchor: { regionId: 'frame-1' },
        placement: 'inside',
      },
      localCtx,
      () => ({
        scene: localScene,
        viewport: rect(0, 0, 2600, 1400),
        zoom: 1,
        pending: [pendingTyped],
      }),
      writersOf({ width: 312, height: 195 }),
    );
    if (movedTyped?.proposal?.kind !== 'add') throw new Error('Expected moved typed add');
    expect(rectsIntersect(movedTyped.proposal.elements[0]!, frameBounds)).toBe(false);
  });
});

describe('sketch semantics and pending sourceText', () => {
  it.each([
    ['circle', { items: [{ kind: 'circle' as const, cx: 50, cy: 50, rx: 20 }] }, 'circle'],
    [
      'labeled circle',
      { items: [{ kind: 'circle' as const, cx: 50, cy: 50, rx: 20, label: 'O' }] },
      'circle "O"',
    ],
    [
      'vertical line',
      { items: [{ kind: 'line' as const, x1: 50, y1: 10, x2: 50, y2: 90 }] },
      'vertical line',
    ],
    [
      'horizontal line',
      { items: [{ kind: 'line' as const, x1: 10, y1: 50, x2: 90, y2: 50 }] },
      'horizontal line',
    ],
    [
      'dashed diagonal line',
      { items: [{ kind: 'line' as const, x1: 10, y1: 10, x2: 90, y2: 90, dashed: true }] },
      'dashed line',
    ],
    [
      'triangle',
      {
        items: [
          {
            kind: 'polygon' as const,
            points: [
              [10, 80],
              [50, 10],
              [90, 80],
            ] as Array<[number, number]>,
            closed: true,
          },
        ],
      },
      'triangle',
    ],
    [
      'grid',
      { items: [{ kind: 'grid' as const, rows: 3, cols: 3, outerBorder: true }] },
      '3x3 grid',
    ],
    ['text', { items: [{ kind: 'text' as const, x: 50, y: 50, text: 'X' }] }, 'text "X"'],
  ])(
    'records %s sourceText and preserves it in pendingRegions',
    async (_name, partial, expected) => {
      const made = await materializeProposal(
        {
          id: 'sk-1',
          kind: 'sketch',
          style: 'handwriting',
          anchor: {},
          placement: 'auto',
          sketch: { width: 100, height: 100, ...partial },
        },
        contextWith([]),
        () => ({ scene: sceneOf(), viewport, zoom: 1, pending: [] }),
        writersOf(SIZE),
      );
      if (made?.proposal?.kind !== 'add') throw new Error('Expected add proposal');
      expect(made.proposal.elements[0]?.type).toBe('stroke');
      if (made.proposal.elements[0]?.type === 'stroke') {
        expect(made.proposal.elements[0].sourceText).toBe(expected);
      }
      const regions = pendingRegions([made.proposal], sceneOf());
      expect(regions[0]?.content).toBe(expected);
    },
  );
});
