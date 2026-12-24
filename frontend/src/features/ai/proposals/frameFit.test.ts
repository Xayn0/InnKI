/**
 * Reproduces the owner's hand-drawn rectangle bug and checks that content written inside frames
 * fills the true interior without touching or crossing the drawn borders.
 */
import { describe, expect, it } from 'vitest';
import {
  distanceToSegment,
  rectBottom,
  rectContainsRect,
  rectRight,
  rectUnion,
  type Point,
  type Rect,
  type StrokeElement,
} from '@/features/canvas';
import { measureByHand, writeByHand } from '@/features/handwriting';
import type { CanvasProposal } from '../protocol';
import { contextWith, rect, sceneOf } from '../testing/fixtures';
import { WrittenPage } from '../testing/WrittenPage';
import { innerBoxOf } from './innerBox';
import { materializeProposal } from './materializeProposal';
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
});
