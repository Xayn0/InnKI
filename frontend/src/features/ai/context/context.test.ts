import { describe, expect, it, vi } from 'vitest';
import { getCanvas, type CanvasHandle, type SceneData } from '@/features/canvas';
import { readPage } from '../page/readPage';
import type { PendingProposal } from '../proposals/PendingProposal';
import { block, openScene, rect, sceneOf, stroke, typedResult } from '../testing/fixtures';
import { buildRunContext, type RunSettings } from './buildRunContext';
import { pendingRegions, withPending } from './pendingRegions';
import { toPixelRect, toVisiblePixels, toWorldRect } from './pixelMapping';

describe('pixel mapping', () => {
  const mapping = { worldRect: rect(100, -50, 800, 400), widthPx: 400, heightPx: 200 };

  it('converts world to pixels and back', () => {
    const world = rect(300, 50, 40, 20);
    expect(toPixelRect(mapping, world)).toEqual(rect(100, 50, 20, 10));
    expect(toWorldRect(mapping, rect(100, 50, 20, 10))).toEqual(world);
  });

  it('clips to the image and reports what is outside of it', () => {
    expect(toVisiblePixels(mapping, rect(0, -50, 200, 100))).toEqual(rect(0, 0, 50, 50));
    expect(toVisiblePixels(mapping, rect(2000, 0, 10, 10))).toBeNull();
  });
});

describe('the regions of a page', () => {
  it('separates the selected strokes from the writing around them', () => {
    const line = [0, 1, 2, 3].map((i) => stroke(`s${i}`, rect(100 + i * 25, 100, 20, 30)));
    const { regions } = readPage(sceneOf(...line), ['s2', 's3'], 1000);
    expect(regions.map(({ id, selected, elementIds }) => ({ id, selected, elementIds }))).toEqual([
      { id: 'ink-1', selected: true, elementIds: ['s2', 's3'] },
      { id: 'ink-2', selected: false, elementIds: ['s0', 's1'] },
    ]);
  });

  it('includes the source text of blocks', () => {
    const scene = sceneOf(block('b', rect(10, 10, 100, 50), '$x = 1$'));
    expect(readPage(scene).regions).toEqual([
      {
        id: 'b',
        kind: 'block',
        elementIds: ['b'],
        bounds: rect(10, 10, 100, 50),
        selected: false,
        author: 'user',
        content: '$x = 1$',
      },
    ]);
  });

  it('keeps strokes sharing a groupId together as one region even across wide line spacing', () => {
    const poem = [0, 1, 2, 3].map((i) => ({
      ...stroke(`poem-${i}`, rect(400, 100 + i * 80, 180, 20)),
      groupId: 'poem-group',
    }));
    const other = stroke('other', rect(100, 100, 100, 20));
    const { regions } = readPage(sceneOf(other, ...poem), [], 1000);
    expect(regions.map(({ id, elementIds }) => ({ id, elementIds }))).toEqual([
      { id: 'ink-1', elementIds: ['other'] },
      { id: 'ink-2', elementIds: ['poem-0', 'poem-1', 'poem-2', 'poem-3'] },
    ]);
  });

  it('still splits a grouped writing when it is taller than maxHeight', () => {
    const poem = [0, 1, 2, 3].map((i) => ({
      ...stroke(`poem-${i}`, rect(400, 100 + i * 80, 180, 20)),
      groupId: 'poem-group',
    }));
    const { regions } = readPage(sceneOf(...poem), [], 120);
    expect(regions.length).toBeGreaterThan(1);
    expect(regions.flatMap((r) => r.elementIds)).toEqual(['poem-0', 'poem-1', 'poem-2', 'poem-3']);
  });

  it('separates selected strokes even when they share a groupId with unselected ones', () => {
    const poem = [0, 1].map((i) => ({
      ...stroke(`poem-${i}`, rect(400, 100 + i * 80, 180, 20)),
      groupId: 'poem-group',
    }));
    const { regions } = readPage(sceneOf(...poem), ['poem-1'], 1000);
    expect(regions.map(({ selected, elementIds }) => ({ selected, elementIds }))).toEqual([
      { selected: true, elementIds: ['poem-1'] },
      { selected: false, elementIds: ['poem-0'] },
    ]);
  });
});

describe('buildRunContext', () => {
  const NEAR = rect(100, 100, 200, 30);
  const FAR = rect(100, 9000, 200, 30);
  const scene = sceneOf(stroke('near', NEAR), stroke('far', FAR));

  async function build(
    content: SceneData,
    settings: Partial<RunSettings> = {},
    patch: Partial<CanvasHandle> = {},
  ) {
    const { close } = openScene('doc', content);
    const canvas = getCanvas('doc');
    if (!canvas) throw new Error('The canvas is not open.');
    close();
    const all: RunSettings = {
      scope: 'document',
      answerStyle: 'typed',
      pending: [],
      ...settings,
    };
    return buildRunContext({ ...canvas, ...patch }, 'Notes', all);
  }

  it('sends the whole document, and each region in the pixels of its own image', async () => {
    const { canvas, images } = await build(scene);
    expect(canvas).toMatchObject({ focus: 'viewport', isComplete: true });
    expect(canvas.moreSnapshots).toHaveLength(1);
    expect(canvas.regions.map(({ id, image }) => [id, image])).toEqual([
      ['ink-1', 0],
      ['ink-2', 1],
    ]);
    const [near, far] = canvas.regions;
    expect(toWorldRect(images[0]!, near!.rect)).toEqual(NEAR);
    expect(toWorldRect(images[1]!, far!.rect)).toEqual(FAR);
  });

  it('admits that parts are missing when capturing them takes too long', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const { canvas } = await build(
      scene,
      {},
      {
        renderSnapshot: async (worldRect) => {
          now.mockReturnValue(60_000);
          const { width: widthPx, height: heightPx } = worldRect;
          return { imageBase64: 'aQ==', mediaType: 'image/png', worldRect, widthPx, heightPx };
        },
      },
    );
    now.mockRestore();
    expect(canvas.moreSnapshots).toEqual([]);
    expect(canvas.isComplete).toBe(false);
    expect(canvas.regions.map(({ id }) => id)).toEqual(['ink-1']);
  });

  it('sends only what is on screen, and says that there is more', async () => {
    const { canvas } = await build(scene, { scope: 'visible' });
    expect(canvas).toMatchObject({ scope: 'visible', isComplete: false, moreSnapshots: [] });
    expect(canvas.regions.map(({ id }) => id)).toEqual(['ink-1']);
    const { canvas: small } = await build(sceneOf(stroke('near', NEAR)), { scope: 'visible' });
    expect(small.isComplete).toBe(true);
  });

  it('is only about the selection when there is one', async () => {
    const { canvas } = await build(scene, {}, { getSelection: () => ['near'] });
    expect(canvas).toMatchObject({ focus: 'selection', scope: 'visible', moreSnapshots: [] });
  });

  it('describes the sections of the page with the paper that is free in them', async () => {
    const lines = (id: string, x: number, y: number) =>
      [0, 1, 2].map((line) => stroke(`${id}${line}`, rect(x, y + line * 50, 30, 30)));
    const { canvas, sections } = await build(
      sceneOf(...lines('a', 100, 100), ...lines('b', 600, 100), ...lines('c', 100, 400)),
    );
    expect(canvas.sections).toMatchObject([
      { id: 'section-1', image: 0, freeRight: 470, freeBelow: 170 },
      { id: 'section-2', image: 0, freeRight: 470, freeBelow: undefined },
      { id: 'section-3', image: 0, freeRight: undefined, freeBelow: undefined },
    ]);
    const [first] = canvas.sections ?? [];
    expect(first?.regionIds).not.toEqual([]);
    expect(sections.get('section-1')?.elementIds.toSorted()).toEqual(['a0', 'a1', 'a2']);
  });

  it('lists pending results, also when they are off screen', async () => {
    const near = typedResult('near-result', rect(400, 100, 200, 100), '$1$');
    const far = typedResult('far-result', rect(400, 9000, 200, 100), '$2$');
    const { canvas, regions } = await build(sceneOf(stroke('near', NEAR)), {
      scope: 'visible',
      pending: [
        { id: 'p1', kind: 'add', ...near },
        { id: 'p2', kind: 'add', ...far },
      ],
    });
    const pending = canvas.regions.filter((region) => region.pending);
    expect(pending.map(({ id, content }) => [id, content])).toEqual([
      ['pending-1', '$1$'],
      ['pending-2', '$2$'],
    ]);
    expect(pending[1]?.rect.height).toBe(0);
    expect(regions.get('pending-2')?.proposalId).toBe('p2');
  });
});

describe('pendingRegions', () => {
  const old = block('b', rect(100, 300, 200, 40), 'old');

  it('describe handwriting as one region with its source', () => {
    const parts = [0, 1].map((index) => ({
      ...stroke(`part-${index}`, rect(400 + index * 30, 100, 20, 30)),
      groupId: 'group',
    }));
    const data = { kind: 'markdown', markdown: '$x$' } as const;
    expect(pendingRegions([{ id: 'p', kind: 'add', data, elements: parts }], sceneOf())).toEqual([
      {
        id: 'group',
        kind: 'ink',
        elementIds: ['part-0', 'part-1'],
        bounds: rect(400, 100, 50, 30),
        selected: false,
        author: 'user',
        content: '$x$',
        proposalId: 'p',
      },
    ]);
  });

  it('take the place of the block that is edited', () => {
    const data = { kind: 'markdown', markdown: 'new' } as const;
    const edit: PendingProposal = {
      id: 'p',
      kind: 'edit',
      blockId: 'b',
      data,
      size: { width: 200, height: 60 },
      scale: 1,
      offset: { x: 0, y: 0 },
      replacement: block('other', rect(100, 300, 200, 60), 'new'),
    };
    const scene = sceneOf(old);
    const all = withPending(readPage(scene).regions, pendingRegions([edit], scene));
    expect(all).toMatchObject([{ id: 'b', content: 'new', proposalId: 'p' }]);
  });
});

describe('region colors and block descriptions', () => {
  it('collects non-default pen colors for ink regions and omits default-only regions', () => {
    const colored = [
      { ...stroke('s1', rect(10, 10, 20, 20)), color: 'ink.default' },
      { ...stroke('s2', rect(35, 10, 20, 20)), color: 'ink.blue' },
      { ...stroke('s3', rect(60, 10, 20, 20)), color: 'ink.red' },
    ];
    const plain = [stroke('p1', rect(500, 500, 20, 20))];
    const regions = readPage(sceneOf(...colored, ...plain), [], 1000).regions;
    const inkColored = regions.find((r) => r.elementIds.includes('s1'));
    const inkPlain = regions.find((r) => r.elementIds.includes('p1'));
    expect(inkColored?.colors).toEqual(['default', 'blue', 'red']);
    expect(inkPlain?.colors).toBeUndefined();
  });

  it('includes block title and full plot axis metadata in region text', () => {
    const titled = block('b1', rect(10, 10, 100, 50), '$x = 1$');
    titled.data = { kind: 'markdown', title: 'Solution', markdown: '$x = 1$' };
    const plot = {
      ...block('b2', rect(200, 10, 120, 80)),
      data: {
        kind: 'plot' as const,
        title: 'Parabola',
        plot: {
          xLabel: 'time',
          yLabel: 'height',
          xRange: [0, 4] as [number, number],
          yRange: [0, 16] as [number, number],
          series: [
            {
              label: 'h(t)',
              points: [
                [0, 0],
                [4, 16],
              ] as [number, number][],
            },
          ],
        },
      },
    };
    const regions = readPage(sceneOf(titled, plot)).regions;
    expect(regions.find((r) => r.id === 'b1')?.content).toBe('Solution\n$x = 1$');
    expect(regions.find((r) => r.id === 'b2')?.content).toContain('Parabola');
    expect(regions.find((r) => r.id === 'b2')?.content).toContain('y from 0 to 16');
    expect(regions.find((r) => r.id === 'b2')?.content).toContain('x-axis: time');
    expect(regions.find((r) => r.id === 'b2')?.content).toContain('y-axis: height');
  });

  it('assigns distinct ai-N ids with sourceText and keeps AI strokes separate from user ink', () => {
    const user = stroke('u1', rect(100, 100, 80, 30));
    const ai = [
      { ...stroke('a1', rect(100, 140, 80, 30)), author: 'ai' as const, sourceText: '$x = 2$' },
      { ...stroke('a2', rect(190, 140, 80, 30)), author: 'ai' as const },
    ];
    const { regions } = readPage(sceneOf(user, ...ai), [], 1000);
    expect(regions.map(({ id, author, content }) => ({ id, author, content }))).toEqual([
      { id: 'ink-1', author: 'user', content: undefined },
      { id: 'ai-1', author: 'ai', content: '$x = 2$' },
    ]);
  });

  it('transfers selected state from superseded originals to pending replacements', () => {
    const original = {
      id: 'ink-1',
      kind: 'ink' as const,
      elementIds: ['s1'],
      bounds: rect(10, 10, 100, 40),
      selected: true,
      author: 'user' as const,
    };
    const replacement = {
      id: 'ai-1',
      kind: 'ai' as const,
      elementIds: ['a1'],
      bounds: rect(10, 10, 100, 40),
      selected: false,
      author: 'ai' as const,
      proposalId: 'p1',
      replacesElementIds: ['s1'],
    };
    const merged = withPending([original], [replacement]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.id).toBe('ai-1');
    expect(merged[0]?.selected).toBe(true);
  });
});
