import { describe, expect, it } from 'vitest';
import {
  getCanvas,
  rectUnion,
  type AnnotationElement,
  type ImageElement,
  type SnapshotRegionTag,
  type StrokeElement,
  type TextElement,
} from '@/features/canvas';
import { drawSketch } from '@/features/handwriting';
import { readPage } from '../page/readPage';
import { materializeProposal } from '../proposals/materializeProposal';
import type { PendingProposal } from '../proposals/PendingProposal';
import { block, openScene, page, rect, sceneOf, stroke } from '../testing/fixtures';
import { assignAliases } from './assignAliases';
import { buildRunContext } from './buildRunContext';
import { detectGrid } from './detectGrid';
import type { CanvasRegion } from './findRegions';
import { pendingRegions, withPending } from './pendingRegions';
import { IMAGE_SIDE, legibleSide } from './planImages';
import { resolveElement, resolveElementIds, resolveRegion } from './resolveId';

function lineStroke(
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  author: 'user' | 'ai' = 'user',
): StrokeElement {
  const minX = Math.min(x1, x2);
  const minY = Math.min(y1, y2);
  const steps = 10;
  const points = Array.from({ length: steps + 1 }, (_, i) => [
    x1 + ((x2 - x1) * i) / steps - minX,
    y1 + ((y2 - y1) * i) / steps - minY,
    0.5,
  ]).flat();
  return {
    id,
    type: 'stroke',
    author,
    createdAt: 0,
    tool: 'pen',
    color: 'ink.default',
    size: 3,
    simulatePressure: false,
    x: minX,
    y: minY,
    width: Math.max(2, Math.abs(x2 - x1)),
    height: Math.max(2, Math.abs(y2 - y1)),
    points,
  };
}

describe('assignAliases and resolveId', () => {
  it('assigns deterministic short semantic IDs in reading order across all region kinds', () => {
    const regions: CanvasRegion[] = [
      {
        id: 'raw-b2',
        kind: 'block',
        elementIds: ['raw-b2'],
        bounds: rect(400, 300, 120, 60),
        selected: false,
      },
      {
        id: 'raw-b1',
        kind: 'block',
        elementIds: ['raw-b1'],
        bounds: rect(50, 50, 120, 60),
        selected: false,
      },
      {
        id: 'raw-f',
        kind: 'frame',
        elementIds: ['f1'],
        bounds: rect(200, 50, 140, 80),
        selected: false,
      },
      {
        id: 'raw-d',
        kind: 'divider',
        elementIds: ['d1'],
        bounds: rect(50, 150, 500, 4),
        selected: false,
      },
      {
        id: 'raw-ink',
        kind: 'ink',
        elementIds: ['s1'],
        bounds: rect(50, 180, 100, 30),
        selected: false,
      },
      {
        id: 'raw-ai',
        kind: 'ai',
        elementIds: ['a1'],
        bounds: rect(200, 180, 100, 30),
        selected: false,
      },
      {
        id: 'raw-t',
        kind: 'text',
        elementIds: ['t1'],
        bounds: rect(350, 180, 80, 24),
        selected: false,
      },
      {
        id: 'raw-img',
        kind: 'image',
        elementIds: ['im1'],
        bounds: rect(50, 240, 100, 80),
        selected: false,
      },
      {
        id: 'raw-pdf',
        kind: 'pdf-page',
        elementIds: ['p1'],
        bounds: rect(200, 240, 100, 80),
        selected: false,
      },
      {
        id: 'raw-ann',
        kind: 'annotation',
        elementIds: ['an1'],
        bounds: rect(350, 240, 40, 40),
        selected: false,
      },
      {
        id: 'raw-pend',
        kind: 'block',
        elementIds: ['pn1'],
        bounds: rect(50, 360, 120, 50),
        selected: false,
        proposalId: 'prop-1',
      },
    ];

    const { regions: aliased } = assignAliases(regions);
    const byElement = new Map(aliased.map((r) => [r.elementIds[0]!, r.id]));
    expect(byElement.get('raw-b1')).toBe('blk-1');
    expect(byElement.get('raw-b2')).toBe('blk-2');
    expect(byElement.get('f1')).toBe('frame-1');
    expect(byElement.get('d1')).toBe('div-1');
    expect(byElement.get('s1')).toBe('ink-1');
    expect(byElement.get('a1')).toBe('ai-1');
    expect(byElement.get('t1')).toBe('txt-1');
    expect(byElement.get('im1')).toBe('img-1');
    expect(byElement.get('p1')).toBe('pdf-1');
    expect(byElement.get('an1')).toBe('ann-1');
    expect(byElement.get('pn1')).toBe('pending-1');
  });

  it('deduplicates regions superseded by replacesElementIds before aliasing', () => {
    const oldStroke = stroke('s-old-nanoid', rect(100, 100, 140, 30));
    const replacement = block('b-new-nanoid', rect(100, 100, 140, 40), 'clean');
    const scene = sceneOf(oldStroke);
    const pending: PendingProposal = {
      id: 'prop-replace',
      kind: 'replace',
      data: replacement.data,
      elements: [replacement],
      target: [{ id: 's-old-nanoid', x: 100, y: 100 }],
      showsOriginal: false,
    };

    const existing: CanvasRegion[] = [
      {
        id: 'ink-1',
        kind: 'ink',
        elementIds: ['s-old-nanoid'],
        bounds: rect(100, 100, 140, 30),
        selected: false,
      },
    ];
    const waiting = pendingRegions([pending], scene);
    const deduped = withPending(existing, waiting);
    const { regions } = assignAliases(deduped);

    expect(regions).toHaveLength(1);
    expect(regions[0]?.id).toBe('pending-1');
    expect(regions[0]?.proposalId).toBe('prop-replace');
  });

  it('resolves semantic block aliases in edit proposals and falls back to raw element IDs', async () => {
    const realBlock = block('nanoid-block-42', rect(100, 100, 220, 60), 'Old text');
    const textEl: TextElement = {
      id: 'nanoid-txt-7',
      type: 'text',
      author: 'user',
      createdAt: 0,
      x: 100,
      y: 220,
      width: 120,
      height: 30,
      text: 'Hello',
      fontSize: 18,
      color: 'ink.default',
    };
    const annEl: AnnotationElement = {
      id: 'nanoid-ann-9',
      type: 'annotation',
      author: 'ai',
      createdAt: 0,
      x: 260,
      y: 220,
      width: 40,
      height: 40,
      style: 'check',
      color: 'ink.green',
    };
    const scene = sceneOf(realBlock, textEl, annEl);
    const { close } = openScene('doc-alias', scene, rect(0, 0, 1000, 800));
    const canvas = getCanvas('doc-alias')!;
    close();

    const capturedTags: SnapshotRegionTag[][] = [];
    const context = await buildRunContext(
      {
        ...canvas,
        renderSnapshot: async (worldRect, options) => {
          capturedTags.push([...(options.regionTags ?? [])]);
          return {
            imageBase64: 'aQ==',
            mediaType: 'image/png',
            worldRect,
            widthPx: worldRect.width,
            heightPx: worldRect.height,
          };
        },
      },
      'Test',
      { scope: 'visible', answerStyle: 'typed', pending: [] },
    );

    expect(context.canvas.regions.map((r) => r.id)).toEqual(['blk-1', 'txt-1', 'ann-1']);
    expect(capturedTags[0]?.map((t) => [t.id, t.kind])).toEqual([
      ['blk-1', 'block'],
      ['txt-1', 'text'],
      ['ann-1', 'annotation'],
    ]);

    expect(resolveRegion('blk-1', context)?.elementIds).toEqual(['nanoid-block-42']);
    expect(resolveElement('blk-1', context, scene)?.id).toBe('nanoid-block-42');
    expect(resolveElement('nanoid-block-42', context, scene)?.id).toBe('nanoid-block-42');
    expect(resolveElementIds('blk-1', context, scene)).toEqual(['nanoid-block-42']);

    const edited = await materializeProposal(
      { id: 'e1', kind: 'edit', blockId: 'blk-1', markdown: 'Updated text' },
      context,
      () => ({ scene, viewport: rect(0, 0, 1000, 800), zoom: 1, pending: [] }),
      {
        size: async () => ({ width: 220, height: 60 }),
        write: async () => ({ strokes: [], size: { width: 0, height: 0 } }),
      },
    );
    expect(edited?.proposal).toMatchObject({
      kind: 'edit',
      blockId: 'nanoid-block-42',
      data: { kind: 'markdown', markdown: 'Updated text' },
    });
  });
});

describe('detectGrid', () => {
  it('detects a hand-drawn 3x3 tic-tac-toe board with X and O marks inside cells', () => {
    const board: StrokeElement[] = [
      lineStroke('v1', 200, 100, 204, 400),
      lineStroke('v2', 300, 100, 298, 400),
      lineStroke('h1', 100, 200, 400, 202),
      lineStroke('h2', 100, 300, 400, 298),
      lineStroke('x1', 120, 120, 180, 180),
      lineStroke('x2', 180, 120, 120, 180),
    ];
    const bounds = rectUnion(board)!;
    const detected = detectGrid(board, bounds);
    expect(detected?.rows).toBe(3);
    expect(detected?.cols).toBe(3);
    expect(detected?.colEdges).toEqual([100, 202, 299, 400]);
    expect(detected?.rowEdges).toEqual([100, 201, 299, 400]);
  });

  it('detects uneven grid bar coordinates accurately', () => {
    const board: StrokeElement[] = [
      lineStroke('v1', 210, 100, 210, 400),
      lineStroke('v2', 330, 100, 330, 400),
      lineStroke('h1', 100, 180, 400, 180),
      lineStroke('h2', 100, 310, 400, 310),
    ];
    const detected = detectGrid(board, rectUnion(board)!);
    expect(detected).toEqual({
      rows: 3,
      cols: 3,
      colEdges: [100, 211, 331, 400],
      rowEdges: [100, 181, 311, 400],
    });
  });

  it('detects AI-drawn sketch grids with and without outer borders and populates ContextRegion.grid', async () => {
    const sketch = drawSketch(
      {
        width: 300,
        height: 300,
        items: [{ kind: 'grid', rows: 3, cols: 3, outerBorder: true }],
      },
      { color: 'ink.default', size: 2.5, letterHeight: 22 },
      { width: 300, height: 300 },
    );
    const placed = sketch.strokes.map((s) => ({ ...s, x: s.x + 100, y: s.y + 100, groupId: 'g1' }));
    const bounds = rectUnion(placed)!;
    const grid = detectGrid(placed, bounds);
    expect(grid?.rows).toBe(3);
    expect(grid?.cols).toBe(3);
    expect(grid?.colEdges).toHaveLength(4);
    expect(grid?.rowEdges).toHaveLength(4);

    const scene = sceneOf(...placed);
    const { close } = openScene('doc-grid', scene, rect(0, 0, 1000, 800));
    const canvas = getCanvas('doc-grid')!;
    close();
    const ctx = await buildRunContext(canvas, 'Grid', {
      scope: 'visible',
      answerStyle: 'handwriting',
      pending: [],
    });
    expect(ctx.canvas.regions[0]?.grid?.rows).toBe(3);
    expect(ctx.canvas.regions[0]?.grid?.cols).toBe(3);
    expect(ctx.canvas.regions[0]?.grid?.colEdges).toHaveLength(4);
    expect(ctx.canvas.regions[0]?.grid?.rowEdges).toHaveLength(4);
  });

  it('never merges user X marks across cells of an AI 3x3 grid and suppresses inner snapshot tags', async () => {
    const sketch = drawSketch(
      {
        width: 300,
        height: 300,
        items: [{ kind: 'grid', rows: 3, cols: 3, outerBorder: true }],
      },
      { color: 'ink.default', size: 2.5, letterHeight: 22 },
      { width: 300, height: 300 },
    );
    const board = sketch.strokes.map((s) => ({
      ...s,
      x: s.x + 100,
      y: s.y + 100,
      author: 'ai' as const,
      groupId: 'board-group',
    }));
    const marks: StrokeElement[] = [
      lineStroke('x-tl-1', 120, 120, 180, 180),
      lineStroke('x-tl-2', 180, 120, 120, 180),
      lineStroke('x-tr-1', 320, 120, 380, 180),
      lineStroke('x-tr-2', 380, 120, 320, 180),
      lineStroke('x-bl-1', 120, 320, 180, 380),
      lineStroke('x-bl-2', 180, 320, 120, 380),
    ];
    const outside = lineStroke('out-1', 620, 140, 720, 140);
    const scene = sceneOf(...board, ...marks, outside);
    const { close } = openScene('doc-grid-split', scene, rect(0, 0, 1000, 800));
    const canvas = getCanvas('doc-grid-split')!;
    close();

    const capturedTags: SnapshotRegionTag[][] = [];
    const ctx = await buildRunContext(
      {
        ...canvas,
        renderSnapshot: async (worldRect, options) => {
          capturedTags.push([...(options.regionTags ?? [])]);
          return {
            imageBase64: 'aQ==',
            mediaType: 'image/png',
            worldRect,
            widthPx: worldRect.width,
            heightPx: worldRect.height,
          };
        },
      },
      'TTT',
      { scope: 'visible', answerStyle: 'handwriting', pending: [] },
    );

    const userRegions = ctx.canvas.regions.filter((r) => r.kind === 'ink');
    expect(userRegions).toHaveLength(4);
    const boardRegion = ctx.canvas.regions.find((r) => r.kind === 'ai')!;
    expect(boardRegion.grid?.colEdges).toHaveLength(4);
    expect(boardRegion.grid?.rowEdges).toHaveLength(4);

    const tagIds = capturedTags[0]?.map((t) => t.id) ?? [];
    expect(tagIds).toContain(boardRegion.id);
    expect(tagIds).toHaveLength(2);
  });

  it('separates user marks inside a user-drawn 3x3 grid into per-cell ink regions', async () => {
    const board: StrokeElement[] = [
      lineStroke('v1', 200, 100, 200, 400),
      lineStroke('v2', 300, 100, 300, 400),
      lineStroke('h1', 100, 200, 400, 200),
      lineStroke('h2', 100, 300, 400, 300),
      lineStroke('x-tl-1', 120, 120, 180, 180),
      lineStroke('x-tl-2', 180, 120, 120, 180),
      lineStroke('x-tr-1', 320, 120, 380, 180),
      lineStroke('x-tr-2', 380, 120, 320, 180),
      lineStroke('x-bl-1', 120, 320, 180, 380),
      lineStroke('x-bl-2', 180, 320, 120, 380),
    ];
    const scene = sceneOf(...board);
    const { close } = openScene('doc-user-grid', scene, rect(0, 0, 1000, 800));
    const canvas = getCanvas('doc-user-grid')!;
    close();

    const ctx = await buildRunContext(canvas, 'UserGrid', {
      scope: 'visible',
      answerStyle: 'handwriting',
      pending: [],
    });
    expect(ctx.canvas.regions.filter((r) => r.grid !== undefined)).toHaveLength(1);
    expect(ctx.canvas.regions.filter((r) => r.grid === undefined && r.kind === 'ink')).toHaveLength(
      3,
    );
  });

  it('protects grouped grids from having a user strike-through line classified as a divider', async () => {
    const sketch = drawSketch(
      {
        width: 300,
        height: 300,
        items: [{ kind: 'grid', rows: 3, cols: 3, outerBorder: true }],
      },
      { color: 'ink.default', size: 2.5, letterHeight: 22 },
      { width: 300, height: 300 },
    );
    const board = sketch.strokes.map((s) => ({
      ...s,
      x: s.x + 100,
      y: s.y + 100,
      author: 'ai' as const,
      groupId: 'board-group',
    }));
    const strike = lineStroke('strike-mid', 250, 105, 250, 395);
    const xMarks: StrokeElement[] = [
      lineStroke('x-tl-1', 120, 120, 180, 180),
      lineStroke('x-tl-2', 180, 120, 120, 180),
      lineStroke('x-bl-1', 120, 320, 180, 380),
      lineStroke('x-bl-2', 180, 320, 120, 380),
    ];
    const smallNotes = Array.from({ length: 6 }, (_, i) =>
      stroke(`small-${i}`, rect(600 + i * 25, 120, 14, 18)),
    );
    const scene = sceneOf(...board, strike, ...xMarks, ...smallNotes);
    const { close } = openScene('doc-grid-strike', scene, rect(0, 0, 1000, 800));
    const canvas = getCanvas('doc-grid-strike')!;
    close();

    const ctx = await buildRunContext(canvas, 'Strike', {
      scope: 'visible',
      answerStyle: 'handwriting',
      pending: [],
    });
    expect(ctx.canvas.regions.filter((r) => r.kind === 'divider')).toHaveLength(0);
    const boardRegion = ctx.canvas.regions.find((r) => r.kind === 'ai')!;
    expect(boardRegion.grid?.rows).toBe(3);
    const strikeRegion = ctx.canvas.regions.find(
      (r) => r.kind === 'ink' && r.rect.height > 200 && r.rect.width < 40,
    );
    expect(strikeRegion).toBeDefined();
  });

  it('splits pre-filled marks inside an accepted grouped grid and omits grid metadata while pending', async () => {
    const sketch = drawSketch(
      {
        width: 300,
        height: 300,
        items: [
          {
            kind: 'grid',
            rows: 3,
            cols: 3,
            outerBorder: true,
            cells: [{ row: 0, col: 0, text: 'X' }],
          },
        ],
      },
      { color: 'ink.default', size: 2.5, letterHeight: 22 },
      { width: 300, height: 300 },
    );
    const placed = sketch.strokes.map((s, index) => ({
      ...s,
      id: `pf-${index}`,
      x: s.x + 100,
      y: s.y + 100,
      author: 'ai' as const,
      groupId: 'prefilled-board',
      ...(index === 0 ? { sourceText: '3x3 grid (r1c1="X")' } : {}),
    }));
    const pending: PendingProposal = {
      id: 'prop-prefilled',
      kind: 'add',
      data: { kind: 'markdown', markdown: '' },
      elements: placed,
      letterHeight: 22,
      isDrawing: true,
    };
    const pendingRegs = pendingRegions([pending], sceneOf());
    expect(pendingRegs).toHaveLength(1);
    expect(pendingRegs[0]?.grid).toBeUndefined();
    expect(pendingRegs[0]?.content).toBe('3x3 grid (r1c1="X")');

    const scene = sceneOf(...placed);
    const { close } = openScene('doc-prefilled', scene, rect(0, 0, 1000, 800));
    const canvas = getCanvas('doc-prefilled')!;
    close();
    const ctx = await buildRunContext(canvas, 'Prefilled', {
      scope: 'visible',
      answerStyle: 'handwriting',
      pending: [],
    });
    const board = ctx.canvas.regions.find((r) => r.grid !== undefined);
    const inner = ctx.canvas.regions.filter((r) => r.grid === undefined && r.kind === 'ai');
    expect(board?.grid?.rows).toBe(3);
    expect(board?.grid?.cols).toBe(3);
    expect(inner).toHaveLength(1);
    expect(inner[0]!.rect.x).toBeLessThan(board!.grid!.colEdges![1]!);
    expect(inner[0]!.rect.y).toBeLessThan(board!.grid!.rowEdges![1]!);
  });

  it('keeps snapshot tags for background images enclosing a grid while hiding inner mark tags', async () => {
    const sketch = drawSketch(
      {
        width: 300,
        height: 300,
        items: [{ kind: 'grid', rows: 3, cols: 3, outerBorder: true }],
      },
      { color: 'ink.default', size: 2.5, letterHeight: 22 },
      { width: 300, height: 300 },
    );
    const board = sketch.strokes.map((s, index) => ({
      ...s,
      id: `bg-b-${index}`,
      x: s.x + 150,
      y: s.y + 150,
      author: 'ai' as const,
      groupId: 'bg-board',
    }));
    const innerX = [
      lineStroke('bg-x1', 170, 170, 230, 230),
      lineStroke('bg-x2', 230, 170, 170, 230),
    ];
    const bgImage: ImageElement = {
      id: 'bg-img',
      type: 'image',
      author: 'user',
      createdAt: 0,
      assetId: 'asset-bg',
      x: 0,
      y: 0,
      width: 600,
      height: 600,
    };
    const scene = sceneOf(bgImage, ...board, ...innerX);
    const { close } = openScene('doc-bg-grid', scene, rect(0, 0, 1000, 800));
    const canvas = getCanvas('doc-bg-grid')!;
    close();

    const capturedTags: SnapshotRegionTag[][] = [];
    await buildRunContext(
      {
        ...canvas,
        renderSnapshot: async (worldRect, options) => {
          capturedTags.push([...(options.regionTags ?? [])]);
          return {
            imageBase64: 'aQ==',
            mediaType: 'image/png',
            worldRect,
            widthPx: worldRect.width,
            heightPx: worldRect.height,
          };
        },
      },
      'BgGrid',
      { scope: 'visible', answerStyle: 'handwriting', pending: [] },
    );

    const tagKinds = (capturedTags[0] ?? []).map((t) => t.kind).toSorted();
    expect(tagKinds).toEqual(['ai', 'image']);
  });

  it('keeps a page divider just outside a grouped grid', () => {
    const board: StrokeElement[] = [
      { ...lineStroke('gb-t', 100, 100, 400, 100, 'ai'), groupId: 'gb' },
      { ...lineStroke('gb-b', 100, 400, 400, 400, 'ai'), groupId: 'gb' },
      { ...lineStroke('gb-l', 100, 100, 100, 400, 'ai'), groupId: 'gb' },
      { ...lineStroke('gb-r', 400, 100, 400, 400, 'ai'), groupId: 'gb' },
      { ...lineStroke('gb-v1', 200, 100, 200, 400, 'ai'), groupId: 'gb' },
      { ...lineStroke('gb-v2', 300, 100, 300, 400, 'ai'), groupId: 'gb' },
      { ...lineStroke('gb-h1', 100, 200, 400, 200, 'ai'), groupId: 'gb' },
      { ...lineStroke('gb-h2', 100, 300, 400, 300, 'ai'), groupId: 'gb' },
    ];
    const divider = lineStroke('outer-div', 50, 415, 450, 415, 'user');
    const below = stroke('below-note', rect(120, 440, 120, 22));
    const page = readPage(sceneOf(...board, divider, below));
    expect(page.regions.filter((r) => r.kind === 'divider')).toHaveLength(1);
    expect(page.sections).toHaveLength(2);
  });

  it('does not misclassify plain horizontal paragraph lines as a grid', () => {
    const lines = [
      lineStroke('l1', 100, 100, 400, 100),
      lineStroke('l2', 100, 140, 400, 140),
      lineStroke('l3', 100, 180, 400, 180),
    ];
    expect(detectGrid(lines, rectUnion(lines)!)).toBeUndefined();
  });
});

describe('legibleSide print scoping', () => {
  it('ignores offscreen images and pdf pages so handwriting snapshots are not fragmented', () => {
    const writing = Array.from({ length: 6 }, (_, i) =>
      stroke(`w-${i}`, rect(100 + i * 30, 100, 20, 30)),
    );
    const offscreenImage: ImageElement = {
      id: 'img-far',
      type: 'image',
      author: 'user',
      createdAt: 0,
      assetId: 'asset-far',
      x: 5000,
      y: 5000,
      width: 600,
      height: 400,
    };
    const scene = sceneOf(...writing, offscreenImage);
    const viewport = rect(0, 0, 1000, 800);

    expect(legibleSide(scene, viewport)).toBeGreaterThan(IMAGE_SIDE);
    const onScreenPdf = sceneOf(...writing, page('p1', rect(50, 50, 800, 1100)));
    expect(legibleSide(onScreenPdf, viewport)).toBeLessThan(IMAGE_SIDE);
  });
});
