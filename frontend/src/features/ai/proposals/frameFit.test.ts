/**
 * Reproduces the owner's hand-drawn rectangle bug and checks that content written inside frames
 * fills the true interior without touching or crossing the drawn borders.
 */
import { describe, expect, it } from 'vitest';
import {
  capitalHeight,
  distanceToSegment,
  polygonContainsPoint,
  rectBottom,
  rectCenter,
  rectContainsRect,
  rectRight,
  rectUnion,
  type BlockElement,
  type Point,
  type Rect,
  type StrokeElement,
} from '@/features/canvas';
import { measureByHand, writeByHand } from '@/features/handwriting';
import type { CanvasProposal } from '../protocol';
import { block, contextWith, rect, sceneOf, typedResult } from '../testing/fixtures';
import { findFrames } from '../page/frames';
import { drawLooseFrame, WrittenPage } from '../testing/WrittenPage';
import { enclosingInterior, innerBoxOf } from './innerBox';
import { materializeProposal } from './materializeProposal';
import type { PendingProposal } from './PendingProposal';
import { toAcceptCommand } from './resolveProposal';
import type { Writers } from './composeResult';

const POEM = [
  'The page is wide, the lines are few,  ',
  'a box of quiet, drawn in ink.  ',
  'Here words can rest and take their time,  ',
  'and wander slowly, line by line.',
].join('\n');

const PARAGRAPH =
  'A quiet afternoon settles over the notebook while lines of ink spread gently across the open paper, finding room to breathe between every margin without crowding the borders or shrinking into unreadable dust.';

const FORMULA = '$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$';
const MATRIX = '$$\\begin{pmatrix} 1 & 2 & 3 \\\\ 4 & 5 & 6 \\\\ 7 & 8 & 9 \\end{pmatrix}$$';

const GRAPH = {
  directed: true,
  nodes: [
    { id: 'A', label: 'A' },
    { id: 'B', label: 'B' },
    { id: 'C', label: 'C' },
    { id: 'D', label: 'D' },
  ],
  edges: [
    { from: 'A', to: 'B' },
    { from: 'B', to: 'C' },
    { from: 'C', to: 'D' },
    { from: 'D', to: 'A' },
  ],
  layout: 'circle' as const,
};

function polyStroke(id: string, coords: Array<[number, number]>, size = 2.5): StrokeElement {
  const xs = coords.map(([x]) => x);
  const ys = coords.map(([, y]) => y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);
  return {
    id,
    type: 'stroke',
    author: 'user',
    createdAt: 0,
    tool: 'pen',
    color: 'ink.default',
    size,
    simulatePressure: false,
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
    points: coords.flatMap(([x, y]) => [x - minX, y - minY, 0.5]),
  };
}

function linePoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  steps = 24,
): Array<[number, number]> {
  return Array.from({ length: steps + 1 }, (_, i) => [
    x1 + ((x2 - x1) * i) / steps,
    y1 + ((y2 - y1) * i) / steps,
  ]);
}

/**
 * The owner's uneven ~1250 x 400 two-stroke slanted rectangle from the bug report:
 * - Main stroke traces top, slanted right, slanted bottom, slanted left.
 * - Closing stroke closes the small gap at the top-left corner (inside the main stroke's bounds).
 */
function ownersRectangle(scale = 1, offsetX = 100, offsetY = 150): StrokeElement[] {
  const s = (x: number, y: number): [number, number] => [offsetX + x * scale, offsetY + y * scale];
  const main = polyStroke(
    'frame-main',
    [
      ...linePoints(...s(130, 45), ...s(1140, 0)),
      ...linePoints(...s(1140, 0), ...s(1250, 410)),
      ...linePoints(...s(1250, 410), ...s(75, 375)),
      ...linePoints(...s(75, 375), ...s(0, 55)),
    ],
    2.5,
  );
  const closer = polyStroke('frame-closer', linePoints(...s(0, 55), ...s(120, 42), 8), 2.5);
  return [main, closer];
}

function roundedRectangle(x: number, y: number, w: number, h: number, r: number): StrokeElement {
  const pts: Array<[number, number]> = [];
  const arc = (cx: number, cy: number, a0: number, a1: number) => {
    for (let i = 0; i <= 10; i += 1) {
      const a = a0 + ((a1 - a0) * i) / 10;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  };
  arc(x + w - r, y + r, -Math.PI / 2, 0);
  arc(x + w - r, y + h - r, 0, Math.PI / 2);
  arc(x + r, y + h - r, Math.PI / 2, Math.PI);
  arc(x + r, y + r, Math.PI, Math.PI * 1.5);
  pts.push(pts[0]!);
  return polyStroke('rounded', pts, 3);
}

/** Verifies that no part of `box` touches or crosses any segment of `borders`. */
function expectClearsBorders(box: Rect, borders: readonly StrokeElement[]): void {
  const corners: Point[] = [
    { x: box.x, y: box.y },
    { x: rectRight(box), y: box.y },
    { x: rectRight(box), y: rectBottom(box) },
    { x: box.x, y: rectBottom(box) },
  ];
  const edges: Array<[Point, Point]> = [
    [corners[0]!, corners[1]!],
    [corners[1]!, corners[2]!],
    [corners[2]!, corners[3]!],
    [corners[3]!, corners[0]!],
  ];
  for (const stroke of borders) {
    for (let i = 0; i + 4 < stroke.points.length; i += 3) {
      const a: Point = { x: stroke.x + stroke.points[i]!, y: stroke.y + stroke.points[i + 1]! };
      const b: Point = { x: stroke.x + stroke.points[i + 3]!, y: stroke.y + stroke.points[i + 4]! };
      const mid: Point = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      // Neither endpoint nor midpoint of any border segment may lie inside the placed box.
      for (const p of [a, b, mid]) {
        const inside =
          p.x >= box.x && p.x <= rectRight(box) && p.y >= box.y && p.y <= rectBottom(box);
        expect(inside).toBe(false);
      }
      // Every box corner must stay clear of the stroke width.
      for (const c of corners) {
        expect(distanceToSegment(c, a, b)).toBeGreaterThan(stroke.size * 0.4);
      }
      // No box edge may cross the segment.
      for (const [e0, e1] of edges) {
        const d1 = (e1.x - e0.x) * (a.y - e0.y) - (e1.y - e0.y) * (a.x - e0.x);
        const d2 = (e1.x - e0.x) * (b.y - e0.y) - (e1.y - e0.y) * (b.x - e0.x);
        const d3 = (b.x - a.x) * (e0.y - a.y) - (b.y - a.y) * (e0.x - a.x);
        const d4 = (b.x - a.x) * (e1.y - a.y) - (b.y - a.y) * (e1.x - a.x);
        const crosses = d1 * d2 < 0 && d3 * d4 < 0;
        expect(crosses).toBe(false);
      }
    }
  }
}

/** Realistic wrapping block measurer for typed-block tests under jsdom. */
function realisticTypedWriters(): Writers {
  return {
    size: async (data, hint = 'medium') => {
      const maxWidth = hint === 'narrow' ? 320 : hint === 'wide' ? 720 : 480;
      if (data.kind === 'markdown') {
        const explicitLines = data.markdown.split('\n');
        let lineCount = 0;
        let widest = 0;
        for (const line of explicitLines) {
          const natural = Math.max(40, line.trim().length * 9.5);
          const wrapped = Math.max(1, Math.ceil(natural / maxWidth));
          lineCount += wrapped;
          widest = Math.max(widest, Math.min(natural, maxWidth));
        }
        return { width: widest + 28, height: lineCount * 28 + 20 };
      }
      if (data.kind === 'graph') return { width: 300, height: 240 };
      return { width: 480, height: 300 };
    },
    write: writeByHand,
    measure: measureByHand,
  };
}

describe('frame interior and default filling', () => {
  it('fills the owner two-stroke slanted 1250x400 rectangle with a 4-line poem without crossing borders', async () => {
    const frame = ownersRectangle();
    const bounds = rectUnion(frame)!;
    const scene = sceneOf(...frame);
    const context = contextWith([{ id: 'ink-1', bounds, elementIds: frame.map((s) => s.id) }]);
    const viewport = rect(0, 0, 1450, 820);

    const inner = innerBoxOf(bounds, scene);
    expectClearsBorders(inner, frame);

    const proposal: CanvasProposal = {
      id: 'p1',
      kind: 'write',
      style: 'handwriting',
      markdown: POEM,
      anchor: { regionId: 'ink-1' },
      placement: 'inside',
      width: 'medium',
    };
    const made = await materializeProposal(proposal, context, () => ({
      scene,
      viewport,
      zoom: 1,
      pending: [],
    }));
    expect(made?.proposal?.kind).toBe('add');
    if (made?.proposal?.kind !== 'add') return;
    const placed = rectUnion(made.proposal.elements)!;
    expectClearsBorders(placed, frame);
    expect(rectContainsRect(inner, placed)).toBe(true);
    // Must substantially fill the interior (at least 70% of the limiting dimension).
    const fillRatio = Math.max(placed.width / inner.width, placed.height / inner.height);
    expect(fillRatio).toBeGreaterThan(0.75);
  });

  it('writes into a loose frame with gaps at its corners, and stays within its slanted sides', async () => {
    const letter = 95;
    const page = new WrittenPage();
    await page.write(['$S = 4(k+1)$', '$3 | a^2 => 3 | a$'], { x: -2300, y: 300 }, letter);
    const sides = drawLooseFrame(page, { x: 0, y: 0 }, letter);
    const scene = page.scene();
    const [frame] = findFrames(Object.values(scene.elements) as StrokeElement[], letter);
    const bounds = rectUnion(sides)!;
    const elementIds = sides.map(({ id }) => id);
    const context = contextWith([{ id: 'frame-1', bounds, elementIds }]);

    const made = await materializeProposal(
      {
        id: 'p',
        kind: 'write',
        style: 'handwriting',
        markdown: '$a = 2k+1$, $b = 2k+3$\n\n$S = 4(k+1)$\n\n$3 | a^2 => 3 | a$\n\n$n = p k$',
        anchor: { regionId: 'frame-1' },
        placement: 'inside',
        width: 'medium',
      },
      context,
      () => ({ scene, viewport: rect(-2600, -300, 7000, 4000), zoom: 0.22, pending: [] }),
    );

    if (made?.proposal?.kind !== 'add') throw new Error('Expected add');
    const placed = rectUnion(made.proposal.elements)!;
    expectClearsBorders(placed, sides);
    expect(polygonContainsPoint(frame!.outline, rectCenter(placed))).toBe(true);
    expect(placed.width).toBeGreaterThan(0.4 * bounds.width);
  });

  it('keeps rounded rectangle and circle interiors strictly inside their curved borders', () => {
    const rounded = roundedRectangle(100, 100, 500, 260, 70);
    const innerRounded = innerBoxOf(rounded, sceneOf(rounded));
    expectClearsBorders(innerRounded, [rounded]);
    expect(innerRounded.width).toBeGreaterThan(340);
    expect(innerRounded.height).toBeGreaterThan(150);

    const circle = polyStroke(
      'circle',
      Array.from({ length: 65 }, (_, i) => {
        const a = (i / 64) * Math.PI * 2;
        return [300 + Math.cos(a) * 150, 300 + Math.sin(a) * 150];
      }),
      3,
    );
    const innerCircle = innerBoxOf(circle, sceneOf(circle));
    expectClearsBorders(innerCircle, [circle]);
    expect(innerCircle.width).toBeGreaterThan(160);
    expect(innerCircle.height).toBeGreaterThan(160);
  });

  it('fills both wide and narrow frames cleanly with a long paragraph by choosing different wraps', async () => {
    const wideFrame = polyStroke('wide', [
      ...linePoints(100, 100, 1100, 100),
      ...linePoints(1100, 100, 1100, 420),
      ...linePoints(1100, 420, 100, 420),
      ...linePoints(100, 420, 100, 100),
    ]);
    const narrowFrame = polyStroke('narrow', [
      ...linePoints(100, 100, 420, 100),
      ...linePoints(420, 100, 420, 700),
      ...linePoints(420, 700, 100, 700),
      ...linePoints(100, 700, 100, 100),
    ]);

    for (const frame of [wideFrame, narrowFrame]) {
      const scene = sceneOf(frame);
      const inner = innerBoxOf(frame, scene);
      const context = contextWith([{ id: 'ink-1', bounds: frame, elementIds: [frame.id] }]);
      const made = await materializeProposal(
        {
          id: 'p',
          kind: 'write',
          style: 'handwriting',
          markdown: PARAGRAPH,
          anchor: { regionId: 'ink-1' },
          placement: 'inside',
          width: 'medium',
        },
        context,
        () => ({ scene, viewport: rect(0, 0, 1400, 900), zoom: 1, pending: [] }),
      );
      if (made?.proposal?.kind !== 'add') throw new Error('Expected add');
      const placed = rectUnion(made.proposal.elements)!;
      expectClearsBorders(placed, [frame]);
      expect(placed.width / inner.width).toBeGreaterThan(0.6);
      expect(placed.height / inner.height).toBeGreaterThan(0.55);
    }
  });

  it.each([
    ['a formula', FORMULA],
    ['a matrix', MATRIX],
  ])('fills a frame with %s by hand without crossing the border', async (_name, markdown) => {
    const frame = ownersRectangle();
    const bounds = rectUnion(frame)!;
    const scene = sceneOf(...frame);
    const inner = innerBoxOf(bounds, scene);
    const context = contextWith([{ id: 'ink-1', bounds, elementIds: frame.map((s) => s.id) }]);

    const made = await materializeProposal(
      {
        id: 'p',
        kind: 'write',
        style: 'handwriting',
        markdown,
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
        width: 'medium',
      },
      context,
      () => ({ scene, viewport: rect(0, 0, 1450, 820), zoom: 1, pending: [] }),
    );
    if (made?.proposal?.kind !== 'add') throw new Error('Expected add');
    const placed = rectUnion(made.proposal.elements)!;
    expectClearsBorders(placed, frame);
    expect(Math.max(placed.width / inner.width, placed.height / inner.height)).toBeGreaterThan(
      0.75,
    );
  });

  it('fills a frame with a typed block and a graph without crossing borders', async () => {
    const frame = ownersRectangle();
    const bounds = rectUnion(frame)!;
    const scene = sceneOf(...frame);
    const inner = innerBoxOf(bounds, scene);
    const context = contextWith([{ id: 'ink-1', bounds, elementIds: frame.map((s) => s.id) }]);
    const writers = realisticTypedWriters();

    const typedMade = await materializeProposal(
      {
        id: 'p-typed',
        kind: 'write',
        style: 'typed',
        markdown: POEM,
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
        width: 'medium',
      },
      context,
      () => ({ scene, viewport: rect(0, 0, 1450, 820), zoom: 1, pending: [] }),
      writers,
    );
    if (typedMade?.proposal?.kind !== 'add') throw new Error('Expected typed add');
    const typedEl = typedMade.proposal.elements[0]!;
    expectClearsBorders(typedEl, frame);
    expect(Math.max(typedEl.width / inner.width, typedEl.height / inner.height)).toBeGreaterThan(
      0.75,
    );

    const graphMade = await materializeProposal(
      {
        id: 'p-graph',
        kind: 'graph',
        style: 'handwriting',
        graph: GRAPH,
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
      },
      context,
      () => ({ scene, viewport: rect(0, 0, 1450, 820), zoom: 1, pending: [] }),
      writers,
    );
    if (graphMade?.proposal?.kind !== 'add') throw new Error('Expected graph add');
    const graphBounds = rectUnion(graphMade.proposal.elements)!;
    expectClearsBorders(graphBounds, frame);
    expect(
      Math.max(graphBounds.width / inner.width, graphBounds.height / inner.height),
    ).toBeGreaterThan(0.7);
  });

  it('handles frames with a heading written inside and caps a short label near user writing', async () => {
    const page = new WrittenPage();
    const heading = await page.write(['Poem'], { x: 420, y: 185 }, 26);
    const frame = ownersRectangle();
    const scene = sceneOf(...frame, ...heading);
    const bounds = rectUnion(frame)!;
    const inner = innerBoxOf(bounds, scene);
    expectClearsBorders(inner, [...frame, ...heading]);

    const context = contextWith([
      { id: 'ink-1', bounds, elementIds: [...frame, ...heading].map((s) => s.id) },
    ]);
    const made = await materializeProposal(
      {
        id: 'p-label',
        kind: 'write',
        style: 'handwriting',
        markdown: 'Hi',
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
        width: 'medium',
      },
      context,
      () => ({ scene, viewport: rect(0, 0, 1450, 820), zoom: 1, pending: [] }),
    );
    if (made?.proposal?.kind !== 'add') throw new Error('Expected add');
    const placed = rectUnion(made.proposal.elements)!;
    expectClearsBorders(placed, [...frame, ...heading]);
    // Short label next to ~26px user heading should stay reasonably capped (not 200px poster text).
    expect(placed.height).toBeLessThan(110);
  });

  it('works cleanly at 15% zoom with a huge world-unit frame', async () => {
    const zoom = 0.15;
    const frame = ownersRectangle(5, 400, 400); // ~6250 x 2050 world units
    const bounds = rectUnion(frame)!;
    const scene = sceneOf(...frame);
    const inner = innerBoxOf(bounds, scene);
    expectClearsBorders(inner, frame);
    // Margin should scale with frame size at 15% zoom (not collapse to 20 world units = 3 screen px).
    expect(inner.y - bounds.y).toBeGreaterThan(100);

    const context = contextWith([{ id: 'ink-1', bounds, elementIds: frame.map((s) => s.id) }]);
    const made = await materializeProposal(
      {
        id: 'p-zoom',
        kind: 'write',
        style: 'handwriting',
        markdown: POEM,
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
        width: 'medium',
      },
      context,
      () => ({ scene, viewport: rect(0, 0, 8000, 5000), zoom, pending: [] }),
    );
    if (made?.proposal?.kind !== 'add') throw new Error('Expected add');
    const placed = rectUnion(made.proposal.elements)!;
    expectClearsBorders(placed, frame);
    expect(Math.max(placed.width / inner.width, placed.height / inner.height)).toBeGreaterThan(0.7);
  });

  it('fills a frame with a plot by hand and typed without crossing borders', async () => {
    const frame = ownersRectangle();
    const bounds = rectUnion(frame)!;
    const scene = sceneOf(...frame);
    const inner = innerBoxOf(bounds, scene);
    const context = contextWith([{ id: 'ink-1', bounds, elementIds: frame.map((s) => s.id) }]);
    const plot = {
      xLabel: 'x',
      xRange: [-2, 2] as [number, number],
      series: [
        {
          label: 'x^2',
          points: Array.from({ length: 41 }, (_, i): [number, number] => {
            const x = -2 + i * 0.1;
            return [x, x * x];
          }),
        },
      ],
    };

    const handPlot = await materializeProposal(
      {
        id: 'p-plot-hand',
        kind: 'plot',
        plot,
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
      },
      { ...context, answerStyle: 'handwriting' },
      () => ({ scene, viewport: rect(0, 0, 1450, 820), zoom: 1, pending: [] }),
    );
    if (handPlot?.proposal?.kind !== 'add') throw new Error('Expected handwritten plot');
    const handBounds = rectUnion(handPlot.proposal.elements)!;
    expectClearsBorders(handBounds, frame);
    expect(
      Math.max(handBounds.width / inner.width, handBounds.height / inner.height),
    ).toBeGreaterThan(0.7);

    const typedPlot = await materializeProposal(
      {
        id: 'p-plot-typed',
        kind: 'plot',
        plot,
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
      },
      { ...context, answerStyle: 'typed' },
      () => ({ scene, viewport: rect(0, 0, 1450, 820), zoom: 1, pending: [] }),
      realisticTypedWriters(),
    );
    if (typedPlot?.proposal?.kind !== 'add') throw new Error('Expected typed plot');
    const typedEl = typedPlot.proposal.elements[0]!;
    expectClearsBorders(typedEl, frame);
    expect(Math.max(typedEl.width / inner.width, typedEl.height / inner.height)).toBeGreaterThan(
      0.8,
    );
  });

  it('handles tiny frames without overflowing and huge frames with explicit fill lifting the cap', async () => {
    const tiny = polyStroke('tiny', [
      ...linePoints(100, 100, 220, 100),
      ...linePoints(220, 100, 220, 170),
      ...linePoints(220, 170, 100, 170),
      ...linePoints(100, 170, 100, 100),
    ]);
    const tinyScene = sceneOf(tiny);
    const tinyCtx = contextWith([{ id: 'ink-1', bounds: tiny, elementIds: ['tiny'] }]);
    const tinyMade = await materializeProposal(
      {
        id: 'p-tiny',
        kind: 'write',
        style: 'handwriting',
        markdown: 'a + b = c',
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
        width: 'medium',
      },
      tinyCtx,
      () => ({ scene: tinyScene, viewport: rect(0, 0, 1200, 800), zoom: 1, pending: [] }),
    );
    if (tinyMade?.proposal?.kind !== 'add') throw new Error('Expected tiny add');
    expectClearsBorders(rectUnion(tinyMade.proposal.elements)!, [tiny]);

    // Huge frame next to normal-sized user writing: default caps "Hi", explicit "fill" fills it.
    const page = new WrittenPage();
    const notes = await page.write(['Notes on the side', 'small text here'], { x: 40, y: 40 }, 22);
    const huge = polyStroke('huge', [
      ...linePoints(100, 200, 1700, 200),
      ...linePoints(1700, 200, 1700, 900),
      ...linePoints(1700, 900, 100, 900),
      ...linePoints(100, 900, 100, 200),
    ]);
    const hugeScene = sceneOf(...notes, huge);
    const hugeInner = innerBoxOf(huge, hugeScene);
    const hugeCtx = contextWith([{ id: 'ink-1', bounds: huge, elementIds: ['huge'] }]);

    const defaultLabel = await materializeProposal(
      {
        id: 'p-def',
        kind: 'write',
        style: 'handwriting',
        markdown: 'Hi',
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
        width: 'medium',
      },
      hugeCtx,
      () => ({ scene: hugeScene, viewport: rect(0, 0, 2000, 1200), zoom: 1, pending: [] }),
    );
    const filledLabel = await materializeProposal(
      {
        id: 'p-fill',
        kind: 'write',
        style: 'handwriting',
        markdown: 'Hi',
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
        width: 'medium',
        size: 'fill',
      },
      hugeCtx,
      () => ({ scene: hugeScene, viewport: rect(0, 0, 2000, 1200), zoom: 1, pending: [] }),
    );
    if (defaultLabel?.proposal?.kind !== 'add' || filledLabel?.proposal?.kind !== 'add') {
      throw new Error('Expected adds');
    }
    const defaultBounds = rectUnion(defaultLabel.proposal.elements)!;
    const filledBounds = rectUnion(filledLabel.proposal.elements)!;
    expect(defaultBounds.height).toBeLessThan(120);
    expect(filledBounds.height / hugeInner.height).toBeGreaterThan(0.75);
    expectClearsBorders(filledBounds, [huge]);
  });

  it('expands a rough sub-box passed inside an empty frame to the full drawn interior', async () => {
    const frame = ownersRectangle();
    const bounds = rectUnion(frame)!;
    const scene = sceneOf(...frame);
    const inner = innerBoxOf(bounds, scene);
    const context = contextWith([{ id: 'ink-1', bounds, elementIds: frame.map((s) => s.id) }]);

    const made = await materializeProposal(
      {
        id: 'p-sub',
        kind: 'write',
        style: 'handwriting',
        markdown: POEM,
        // Model mistakenly supplies a tiny sub-box near the top of the empty rectangle.
        anchor: { regionId: 'ink-1', rect: rect(520, 210, 220, 90) },
        placement: 'inside',
        width: 'medium',
      },
      context,
      () => ({ scene, viewport: rect(0, 0, 1450, 820), zoom: 1, pending: [] }),
    );
    if (made?.proposal?.kind !== 'add') throw new Error('Expected add');
    const placed = rectUnion(made.proposal.elements)!;
    expectClearsBorders(placed, frame);
    expect(Math.max(placed.width / inner.width, placed.height / inner.height)).toBeGreaterThan(
      0.75,
    );
  });
});

/** Four small lines of writing, as a tiny poem of about 90 x 40 looks. */
function tinyWriting(x: number, y: number): StrokeElement[] {
  return Array.from({ length: 4 }, (_, line) =>
    polyStroke(`tiny-${line}`, linePoints(x, y + line * 12, x + 90, y + line * 12 + 3, 6), 2),
  );
}

describe('content at the edge of a slanted frame', () => {
  const frame = ownersRectangle();
  const bounds = rectUnion(frame)!;

  // The slanted top border is at y = 180 above x = 480, and at y = 158 above x = 980. The left one runs
  // from (100, 205) down to (175, 525).
  it.each([
    ['the top border', 435, 186],
    ['the right end of the top border', 1035, 160],
    ['the left border', 142, 330],
  ])('has the whole interior to grow into at %s', async (_name, x, y) => {
    const writing = tinyWriting(x, y);
    const ids = writing.map(({ id }) => id);
    const scene = sceneOf(...frame, ...writing);
    const inner = innerBoxOf(bounds, scene, ids);
    expect(enclosingInterior(rectUnion(writing)!, ids, scene)).toEqual(inner);

    const made = await materializeProposal(
      {
        id: 'm-edge',
        kind: 'move',
        regionIds: ['ink-2'],
        anchor: {},
        placement: 'auto',
        size: 'fill',
      },
      contextWith([
        { id: 'ink-1', bounds, elementIds: frame.map(({ id }) => id) },
        { id: 'ink-2', bounds: rectUnion(writing)!, elementIds: ids },
      ]),
      () => ({ scene, viewport: rect(0, 0, 1450, 820), zoom: 1, pending: [] }),
    );
    if (made?.proposal?.kind !== 'move') throw new Error('Expected move');
    const placed = rectUnion(made.proposal.elements)!;
    expectClearsBorders(placed, frame);
    expect(Math.max(placed.width / inner.width, placed.height / inner.height)).toBeGreaterThan(
      0.95,
    );
  });

  it('stays on its own side of a line that divides the frame', () => {
    const divider = polyStroke('divider', linePoints(500, 150, 500, 555));
    const writing = tinyWriting(390, 188);
    const ids = writing.map(({ id }) => id);
    const scene = sceneOf(...frame, divider, ...writing);
    const inner = enclosingInterior(rectUnion(writing)!, ids, scene)!;
    expectClearsBorders(inner, [...frame, divider]);
    expect(rectRight(inner)).toBeLessThan(500);
    expect(inner.width).toBeGreaterThan(260);
    expect(inner.height).toBeGreaterThan(260);
  });
});

/** Sizes of typed text as Markdown lays it out: it joins lines, unless two spaces end them. */
function wrappingWriters(offered: (widths: readonly number[]) => readonly number[]): Writers {
  return {
    ...realisticTypedWriters(),
    sizeAt: async (data, maxWidths) => {
      if (data.kind !== 'markdown') return [{ width: 480, height: 300 }];
      const lines = data.markdown.split(/ {2}\n|\n\n/).map((line) => line.length * 9.5);
      const widths = offered(maxWidths).map((width) => Math.min(width, Math.max(...lines)));
      return [...new Set(widths)].map((width) => ({
        width,
        height: 20 + 28 * lines.reduce((count, line) => count + Math.ceil(line / width), 0),
      }));
    },
  };
}

describe('typed content in a wide frame', () => {
  const frame = ownersRectangle();
  const bounds = rectUnion(frame)!;
  const scene = sceneOf(...frame);
  const context = contextWith([{ id: 'ink-1', bounds, elementIds: frame.map(({ id }) => id) }]);
  const poem = POEM.split('  \n');
  const longest = Math.max(...poem.map((line) => line.length)) * 9.5;

  async function typeset(proposal: Partial<CanvasProposal>, writers: Writers) {
    const made = await materializeProposal(
      {
        id: 'p',
        kind: 'write',
        style: 'typed',
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
        ...proposal,
      } as CanvasProposal,
      context,
      () => ({ scene, viewport: rect(0, 0, 1450, 820), zoom: 1, pending: [] }),
      writers,
    );
    const [element] = made?.proposal?.kind === 'add' ? made.proposal.elements : [];
    if (element?.type !== 'block') throw new Error('Expected a block');
    expectClearsBorders(element, frame);
    const scale = element.scale ?? 1;
    return { data: element.data, width: element.width / scale, height: element.height / scale };
  }

  it.each([
    ['single line breaks', '\n'],
    ['empty lines', '\n\n'],
    ['hard breaks', '  \n'],
  ])('keeps the lines of a poem with %s', async (_name, lineBreak) => {
    const placed = await typeset(
      { markdown: poem.join(lineBreak) },
      wrappingWriters((widths) => widths),
    );
    expect(placed.width).toBeCloseTo(longest);
    expect(placed.height).toBeCloseTo(20 + 28 * poem.length);
  });

  it('shows the lines of an accepted poem when it is enlarged, as they were measured', async () => {
    const accepted = { ...block('b1', rect(500, 250, 200, 80), poem.join('\n')), scale: 0.5 };
    const page = sceneOf(...frame, accepted);
    const made = await materializeProposal(
      { id: 'm', kind: 'move', regionIds: ['b1'], anchor: {}, placement: 'auto', size: 'fill' },
      contextWith([{ id: 'b1', kind: 'block', bounds: accepted, elementIds: ['b1'] }]),
      () => ({ scene: page, viewport: rect(0, 0, 1450, 820), zoom: 1, pending: [] }),
      wrappingWriters((widths) => widths),
    );
    if (made?.proposal?.kind !== 'move') throw new Error('Expected move');
    const enlarged = toAcceptCommand([made.proposal], page)?.apply(page).elements['b1'];
    expect(enlarged).toMatchObject({ id: 'b1', data: { markdown: poem.join('  \n') } });
  });

  it('still wraps one long paragraph', async () => {
    const placed = await typeset(
      { markdown: PARAGRAPH },
      wrappingWriters((widths) => widths),
    );
    expect(placed.width).toBeLessThan(PARAGRAPH.length * 9.5 * 0.6);
    expect(placed.data).toEqual({ kind: 'markdown', markdown: PARAGRAPH, title: undefined });
  });

  it('uses a measured size when only the wide ones are comfortable', async () => {
    const placed = await typeset(
      { markdown: PARAGRAPH },
      wrappingWriters((widths) => widths.slice(-2)),
    );
    expect([720, 900].map((width) => Math.abs(width - placed.width) < 1e-6)).toContain(true);
  });

  it('keeps the proportions of a graph, which has only one size', async () => {
    const placed = await typeset(
      { kind: 'graph', graph: GRAPH },
      wrappingWriters((widths) => widths),
    );
    expect(placed.width).toBeCloseTo(480);
    expect(placed.height).toBeCloseTo(300);
  });
});

describe('relative sizing: larger twice, smaller, and fill', () => {
  it('grows a pending handwritten result with larger twice and shrinks back with smaller, keeping text verbatim', async () => {
    const scene = sceneOf();
    const viewport = rect(0, 0, 1600, 1000);
    const initial = await materializeProposal(
      {
        id: 'p0',
        kind: 'write',
        style: 'handwriting',
        markdown: POEM,
        anchor: {},
        placement: 'auto',
        width: 'medium',
      },
      contextWith([]),
      () => ({ scene, viewport, zoom: 1, pending: [] }),
    );
    if (initial?.proposal?.kind !== 'add') throw new Error('Expected initial add');
    const h0 = initial.proposal.letterHeight!;

    const resize = async (
      current: PendingProposal,
      size: 'larger' | 'smaller' | 'fill',
      id: string,
    ) => {
      if (current.kind !== 'add') throw new Error('Expected add');
      const bounds = rectUnion(current.elements)!;
      const ctx = contextWith([
        {
          id: 'poem-pending',
          kind: 'ink',
          bounds,
          elementIds: current.elements.map((e) => e.id),
          proposalId: current.id,
        },
      ]);
      const made = await materializeProposal(
        { id, kind: 'move', regionIds: ['poem-pending'], anchor: {}, placement: 'auto', size },
        ctx,
        () => ({ scene, viewport, zoom: 1, pending: [current] }),
      );
      if (made?.proposal?.kind !== 'add') throw new Error('Expected resized add');
      expect(made.takesBack).toEqual([current.id]);
      expect(made.proposal.data).toEqual(current.data);
      return made.proposal;
    };

    const p1 = await resize(initial.proposal, 'larger', 'p1');
    const p2 = await resize(p1, 'larger', 'p2');
    const p3 = await resize(p2, 'smaller', 'p3');

    expect(p1.letterHeight! / h0).toBeCloseTo(1.5, 1);
    expect(p2.letterHeight! / p1.letterHeight!).toBeCloseTo(1.5, 1);
    expect(p3.letterHeight! / p2.letterHeight!).toBeCloseTo(1 / 1.5, 1);

    // Fill on free paper grows to fill the visible screen area.
    const filled = await resize(initial.proposal, 'fill', 'p-fill');
    const filledBounds = rectUnion(filled.elements)!;
    expect(filledBounds.width / viewport.width).toBeGreaterThan(0.65);
  });

  it('compounds larger twice on accepted strokes and scales an accepted poem inside a frame to fill it', async () => {
    const frame = ownersRectangle();
    const frameBounds = rectUnion(frame)!;
    const tinyPoem = await writeByHand(
      { kind: 'markdown', markdown: POEM },
      { color: 'ink.default', size: 2, letterHeight: 11 },
      400,
    );
    const poemStrokes: StrokeElement[] = tinyPoem.strokes.map((s, i) => ({
      ...s,
      id: `poem-${i}`,
      x: s.x + 500,
      y: s.y + 220,
      groupId: 'poem-g',
    }));
    const scene = sceneOf(...frame, ...poemStrokes);
    const inner = innerBoxOf(
      frameBounds,
      scene,
      poemStrokes.map((s) => s.id),
    );
    const poemBounds = rectUnion(poemStrokes)!;
    const ctx = contextWith([
      { id: 'ink-1', bounds: frameBounds, elementIds: frame.map((s) => s.id) },
      { id: 'ink-2', bounds: poemBounds, elementIds: poemStrokes.map((s) => s.id) },
    ]);
    const viewport = rect(0, 0, 1450, 820);

    // First "larger" on accepted strokes inside the frame grows by ~1.5x.
    const m1 = await materializeProposal(
      {
        id: 'm1',
        kind: 'move',
        regionIds: ['ink-2'],
        anchor: {},
        placement: 'auto',
        size: 'larger',
      },
      ctx,
      () => ({ scene, viewport, zoom: 1, pending: [] }),
    );
    if (m1?.proposal?.kind !== 'move') throw new Error('Expected move 1');
    const b1 = rectUnion(m1.proposal.elements)!;
    expect(b1.height / poemBounds.height).toBeCloseTo(1.5, 1);
    expectClearsBorders(b1, frame);

    // Second "larger" referencing the pending move compounds from 1.5x to ~2.25x.
    const ctx2 = contextWith([
      { id: 'ink-1', bounds: frameBounds, elementIds: frame.map((s) => s.id) },
      {
        id: 'm1',
        bounds: b1,
        elementIds: m1.proposal.elements.map((e) => `${e.id}#move`),
        proposalId: 'm1',
      },
    ]);
    const m2 = await materializeProposal(
      { id: 'm2', kind: 'move', regionIds: ['m1'], anchor: {}, placement: 'auto', size: 'larger' },
      ctx2,
      () => ({ scene, viewport, zoom: 1, pending: [m1.proposal!] }),
    );
    if (m2?.proposal?.kind !== 'move') throw new Error('Expected move 2');
    expect(m2.takesBack).toEqual(['m1']);
    const b2 = rectUnion(m2.proposal.elements)!;
    expect(b2.height / b1.height).toBeCloseTo(1.5, 1);
    expectClearsBorders(b2, frame);

    // "fill" scales the accepted poem to fill the full frame interior (excluding itself as obstacle).
    const mFill = await materializeProposal(
      {
        id: 'm-fill',
        kind: 'move',
        regionIds: ['ink-2'],
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
        size: 'fill',
      },
      ctx,
      () => ({ scene, viewport, zoom: 1, pending: [] }),
    );
    if (mFill?.proposal?.kind !== 'move') throw new Error('Expected fill move');
    const bFill = rectUnion(mFill.proposal.elements)!;
    expectClearsBorders(bFill, frame);
    expect(Math.max(bFill.width / inner.width, bFill.height / inner.height)).toBeGreaterThan(0.85);
    expect(capitalHeight(mFill.proposal.elements as StrokeElement[])!).toBeGreaterThan(28);
  });

  it('resizes an accepted typed block via move_regions and applies scale on accept', async () => {
    const existing: BlockElement = {
      ...block('b1', rect(100, 100, 300, 120), POEM),
      scale: 1,
    };
    const scene = sceneOf(existing);
    const ctx = contextWith([{ id: 'b1', kind: 'block', bounds: existing, elementIds: ['b1'] }]);
    const made = await materializeProposal(
      {
        id: 'm-blk',
        kind: 'move',
        regionIds: ['b1'],
        anchor: {},
        placement: 'auto',
        size: 'larger',
      },
      ctx,
      () => ({ scene, viewport: rect(0, 0, 1400, 900), zoom: 1, pending: [] }),
      realisticTypedWriters(),
    );
    if (made?.proposal?.kind !== 'move') throw new Error('Expected block move');
    const movedBlock = made.proposal.elements[0];
    expect(movedBlock?.type).toBe('block');
    if (movedBlock?.type !== 'block') return;
    expect(movedBlock.scale).toBeCloseTo(1.5, 1);

    const command = toAcceptCommand([made.proposal], scene);
    const next = command?.apply(scene);
    const applied = next?.elements['b1'];
    expect(applied?.type).toBe('block');
    if (applied?.type === 'block') {
      expect(applied.scale).toBeCloseTo(1.5, 1);
      expect(applied.width).toBeCloseTo(movedBlock.width);
    }
    expect(command?.revert(next!)).toEqual(scene);
  });

  it('keeps the line breaks of a typed block that is scaled together with ink', async () => {
    const typed = block('b1', rect(100, 100, 303, 120), POEM);
    const note = polyStroke('note', linePoints(100, 240, 300, 250));
    const frame = polyStroke('frame', [
      ...linePoints(600, 100, 1000, 100),
      ...linePoints(1000, 100, 1000, 400),
      ...linePoints(1000, 400, 600, 400),
      ...linePoints(600, 400, 600, 100),
    ]);
    const scene = sceneOf(typed, note, frame);
    const made = await materializeProposal(
      {
        id: 'm-both',
        kind: 'move',
        regionIds: ['b1', 'ink-1'],
        anchor: { regionId: 'ink-2' },
        placement: 'inside',
        size: 'fill',
      },
      contextWith([
        { id: 'b1', kind: 'block', bounds: typed, elementIds: ['b1'] },
        { id: 'ink-1', bounds: note, elementIds: ['note'] },
        { id: 'ink-2', bounds: frame, elementIds: ['frame'] },
      ]),
      () => ({ scene, viewport: rect(0, 0, 1400, 900), zoom: 1, pending: [] }),
    );
    if (made?.proposal?.kind !== 'move') throw new Error('Expected move');
    const moved = made.proposal.elements.find((element) => element.type === 'block');
    if (moved?.type !== 'block') throw new Error('Expected the block');
    expect(moved.scale).not.toBe(1);
    // The block is laid out at this width. A little less, and its longest line would wrap.
    expect(moved.width / (moved.scale ?? 1)).toBeCloseTo(typed.width, 6);
  });

  it('enlarges a pending result when moved into a drawn frame even without an explicit size hint', async () => {
    const frame = ownersRectangle();
    const frameBounds = rectUnion(frame)!;
    const scene = sceneOf(...frame);
    const inner = innerBoxOf(frameBounds, scene);
    const smallPending: PendingProposal = {
      id: 'p-small',
      kind: 'add',
      ...typedResult('draft', rect(500, 220, 160, 80), POEM),
    };
    const ctx = contextWith([
      { id: 'ink-1', bounds: frameBounds, elementIds: frame.map((s) => s.id) },
      {
        id: 'draft',
        kind: 'block',
        bounds: rect(500, 220, 160, 80),
        elementIds: ['draft'],
        proposalId: 'p-small',
      },
    ]);
    const moved = await materializeProposal(
      {
        id: 'm-in',
        kind: 'move',
        regionIds: ['draft'],
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
      },
      ctx,
      () => ({ scene, viewport: rect(0, 0, 1450, 820), zoom: 1, pending: [smallPending] }),
      realisticTypedWriters(),
    );
    if (moved?.proposal?.kind !== 'add') throw new Error('Expected add');
    const el = moved.proposal.elements[0]!;
    expectClearsBorders(el, frame);
    expect(Math.max(el.width / inner.width, el.height / inner.height)).toBeGreaterThan(0.75);
  });
});
