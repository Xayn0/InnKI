import { describe, expect, it } from 'vitest';
import { writeByHand } from '@/features/handwriting';
import { clusterStrokes } from '../layout/clusterStrokes';
import { distance } from '../model/geometry';
import { elementAtPoint, elementsInLasso, marksAlongPath } from '../model/hitTest';
import { inkWidth } from '../model/inkWidth';
import {
  createStrokeElement,
  forEachSample,
  strokeOutline,
  type StrokeStyle,
} from '../model/stroke';
import { createEmptyScene, type Point, type StrokeElement } from '../model/types';
import { isCanvasElement, readScene } from '../model/validation';
import { adjustShape } from './adjustShape';
import { rectangleCorners } from './geometry';
import { recognizeShape } from './recognizeShape';
import { SHAPE_PRESSURE, shapeToPoints } from './renderShape';
import type { CleanShape, SnappedShape } from './types';

interface HandStyle {
  wobble: number;
  samplesPerEdge: number;
  /** Fraction added past start on closed loops (negative = gap). */
  closure?: number;
  /** Extra jitter samples at the end to simulate resting the tip for 0.6 s. */
  holdJitter?: number;
  seed: number;
}

const HANDS = {
  clean: { wobble: 0.005, samplesPerEdge: 20, seed: 1 },
  wobbly: { wobble: 0.025, samplesPerEdge: 24, holdJitter: 8, seed: 2 },
  fast: { wobble: 0.015, samplesPerEdge: 6, closure: -0.05, seed: 3 },
  overshoot: { wobble: 0.018, samplesPerEdge: 18, closure: 0.08, holdJitter: 6, seed: 4 },
} satisfies Record<string, HandStyle>;

const ALL_HANDS = Object.entries(HANDS);
const TRIANGLE_HANDS = ALL_HANDS.filter(([name]) => name !== 'fast');
const ZOOMS = [0.15, 1, 8] as const;

const pt = (x: number, y: number): Point => ({ x, y });
const toFlat = (points: readonly Point[], pressure = 0.6): number[] =>
  points.flatMap(({ x, y }) => [x, y, pressure]);

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Applies smooth hand sway, tip jitter, and zoom scaling (input points are in screen pixels). */
function jitterPath(points: readonly Point[], scale: number, hand: HandStyle, zoom = 1): number[] {
  const rand = mulberry32(hand.seed);
  const n = Math.max(1, points.length - 1);
  const phaseX = rand() * Math.PI * 2;
  const phaseY = rand() * Math.PI * 2;
  const sway = hand.wobble * scale * 0.7;
  const jitter = hand.wobble * scale * 0.25;
  const out = points.map((p, i) => {
    const t = i / n;
    return pt(
      (p.x + Math.sin(t * Math.PI * 3 + phaseX) * sway + (rand() - 0.5) * 2 * jitter) / zoom,
      (p.y + Math.sin(t * Math.PI * 3 + phaseY) * sway + (rand() - 0.5) * 2 * jitter) / zoom,
    );
  });
  const last = out.at(-1);
  if (last && hand.holdJitter) {
    const tipJitter = 2 / zoom;
    for (let i = 0; i < hand.holdJitter; i += 1) {
      out.push(pt(last.x + (rand() - 0.5) * tipJitter, last.y + (rand() - 0.5) * tipJitter));
    }
  }
  return toFlat(out);
}

function samplePolyline(vertices: readonly Point[], perEdge: number): Point[] {
  const out: Point[] = [];
  let prev = vertices[0];
  for (let e = 1; e < vertices.length; e += 1) {
    const next = vertices[e];
    if (!prev || !next) continue;
    for (let i = e === 1 ? 0 : 1; i <= perEdge; i += 1) {
      const t = i / perEdge;
      out.push(pt(prev.x + (next.x - prev.x) * t, prev.y + (next.y - prev.y) * t));
    }
    prev = next;
  }
  return out;
}

function polyFlat(coords: readonly number[], perEdge = 10): number[] {
  const verts: Point[] = [];
  for (let i = 0; i + 1 < coords.length; i += 2) verts.push(pt(coords[i] ?? 0, coords[i + 1] ?? 0));
  return toFlat(samplePolyline(verts, perEdge));
}

const curveFlat = (count: number, at: (t: number, i: number) => [number, number]): number[] =>
  toFlat(Array.from({ length: count }, (_, i) => pt(...at(i / (count - 1), i))));

function drawLine(from: Point, to: Point, hand: HandStyle, zoom = 1): number[] {
  return jitterPath(
    samplePolyline([from, to], hand.samplesPerEdge),
    distance(from, to),
    hand,
    zoom,
  );
}

function drawArrow(
  from: Point,
  to: Point,
  headSize: number,
  hand: HandStyle,
  style: 'backtrack' | 'triangle' = 'backtrack',
  zoom = 1,
): number[] {
  const len = distance(from, to);
  const ux = (to.x - from.x) / len;
  const uy = (to.y - from.y) / len;
  const cos = Math.cos(Math.PI / 6);
  const sin = Math.sin(Math.PI / 6);
  const w1 = pt(to.x - headSize * (ux * cos - uy * sin), to.y - headSize * (uy * cos + ux * sin));
  const w2 = pt(to.x - headSize * (ux * cos + uy * sin), to.y - headSize * (uy * cos - ux * sin));
  const perEdge = Math.max(4, Math.round(hand.samplesPerEdge / 2));
  const shaft = jitterPath(
    samplePolyline([from, to], perEdge * 2),
    len,
    { ...hand, holdJitter: 0 },
    zoom,
  );
  const endX = (shaft.at(-3) ?? to.x / zoom) * zoom;
  const endY = (shaft.at(-2) ?? to.y / zoom) * zoom;
  const headVerts = style === 'backtrack' ? [to, w1, to, w2] : [to, w1, w2, to];
  const head = samplePolyline(headVerts, perEdge)
    .slice(1)
    .map((p) => pt(p.x + endX - to.x, p.y + endY - to.y));
  return [...shaft, ...jitterPath(head, headSize * 2, { ...hand, seed: hand.seed + 99 }, zoom)];
}

function drawPolygon(
  vertices: readonly Point[],
  hand: HandStyle,
  zoom = 1,
  reverse = false,
): number[] {
  const ordered = reverse ? vertices.toReversed() : vertices.slice();
  const first = ordered[0];
  if (!first) return [];
  const pts = samplePolyline([...ordered, first], hand.samplesPerEdge);
  const closure = hand.closure ?? 0;
  const count = Math.max(1, Math.round(pts.length * Math.abs(closure)));
  const adjusted =
    closure < 0
      ? pts.slice(0, pts.length - count)
      : closure > 0
        ? [...pts, ...pts.slice(1, 1 + count)]
        : pts;
  const span = Math.max(...vertices.map((a) => Math.max(...vertices.map((b) => distance(a, b)))));
  return jitterPath(adjusted, span, hand, zoom);
}

function drawEllipse(
  center: Point,
  rx: number,
  ry: number,
  rotation: number,
  hand: HandStyle,
  zoom = 1,
  reverse = false,
  startAngle = 0,
): number[] {
  const steps = hand.samplesPerEdge * 3;
  const sweep = 2 * Math.PI * (1 + (hand.closure ?? 0)) * (reverse ? -1 : 1);
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const pts = Array.from({ length: steps + 1 }, (_, i) => {
    const a = startAngle + (sweep * i) / steps;
    const lx = rx * Math.cos(a);
    const ly = ry * Math.sin(a);
    return pt(center.x + lx * cos - ly * sin, center.y + lx * sin + ly * cos);
  });
  return jitterPath(pts, Math.min(rx, ry) * 2, hand, zoom);
}

function strokeToWorldFlat(stroke: StrokeElement): number[] {
  const out: number[] = [];
  forEachSample(stroke.points, (x, y, pressure) => out.push(stroke.x + x, stroke.y + y, pressure));
  return out;
}

describe('recognizeShape — drawn shapes across zooms and hands', () => {
  const cases: Array<{
    name: string;
    kind: CleanShape['kind'];
    hands?: readonly [string, HandStyle][];
    draw: (hand: HandStyle, zoom: number) => number[];
    check?: (shape: CleanShape, zoom: number) => void;
  }> = [
    {
      name: 'horizontal line snaps level',
      kind: 'line',
      draw: (h, z) => drawLine(pt(100, 100), pt(320, 110), h, z),
      check: (s) => {
        if (s.kind === 'line') expect(s.to.y).toBeCloseTo(s.from.y, 4);
      },
    },
    {
      name: 'vertical line snaps upright',
      kind: 'line',
      draw: (h, z) => drawLine(pt(100, 100), pt(108, 310), h, z),
      check: (s) => {
        if (s.kind === 'line') expect(s.to.x).toBeCloseTo(s.from.x, 4);
      },
    },
    {
      name: 'diagonal line keeps its angle',
      kind: 'line',
      draw: (h, z) => drawLine(pt(50, 50), pt(250, 190), h, z),
      check: (s, z) => {
        if (s.kind === 'line') {
          expect(Math.abs(s.to.x - s.from.x) * z).toBeGreaterThan(150);
          expect(Math.abs(s.to.y - s.from.y) * z).toBeGreaterThan(100);
        }
      },
    },
    {
      name: 'short 90 px line',
      kind: 'line',
      hands: [['clean', HANDS.clean]],
      draw: (h, z) => drawLine(pt(0, 0), pt(90, 2), h, z),
    },
    {
      name: 'long 900 px wobbly line',
      kind: 'line',
      hands: [['wobbly', HANDS.wobbly]],
      draw: (h, z) => drawLine(pt(0, 0), pt(900, 8), h, z),
    },
    {
      name: 'axis-aligned rectangle (CW) snaps upright',
      kind: 'rectangle',
      draw: (h, z) => drawPolygon(rectangleCorners(pt(200, 160), 200, 110, 0.06), h, z),
      check: (s) => {
        if (s.kind === 'rectangle') {
          expect(s.rotation).toBeCloseTo(0, 4);
          expect(s.width).toBeGreaterThan(s.height * 1.4);
        }
      },
    },
    {
      name: 'axis-aligned rectangle (CCW) snaps upright',
      kind: 'rectangle',
      draw: (h, z) => drawPolygon(rectangleCorners(pt(200, 160), 200, 110, 0.06), h, z, true),
      check: (s) => {
        if (s.kind === 'rectangle') expect(s.rotation).toBeCloseTo(0, 4);
      },
    },
    {
      name: 'near-square snaps to equal sides',
      kind: 'rectangle',
      draw: (h, z) => drawPolygon(rectangleCorners(pt(150, 150), 120, 112, 0), h, z),
      check: (s) => {
        if (s.kind === 'rectangle') expect(s.width).toBeCloseTo(s.height, 4);
      },
    },
    {
      name: 'tilted rectangle keeps its tilt',
      kind: 'rectangle',
      draw: (h, z) => drawPolygon(rectangleCorners(pt(200, 200), 180, 100, 0.66), h, z),
      check: (s) => {
        if (s.kind === 'rectangle') expect(Math.abs(s.rotation)).toBeGreaterThan(0.4);
      },
    },
    {
      name: 'equilateral triangle',
      kind: 'triangle',
      hands: TRIANGLE_HANDS,
      draw: (h, z) => drawPolygon([pt(200, 80), pt(290, 230), pt(110, 235)], h, z),
    },
    {
      name: 'right triangle',
      kind: 'triangle',
      hands: TRIANGLE_HANDS,
      draw: (h, z) => drawPolygon([pt(100, 100), pt(103, 240), pt(260, 243)], h, z),
    },
    {
      name: 'obtuse triangle',
      kind: 'triangle',
      hands: TRIANGLE_HANDS,
      draw: (h, z) => drawPolygon([pt(80, 220), pt(200, 140), pt(340, 222)], h, z),
    },
    {
      name: 'near-circle snaps to an exact circle',
      kind: 'ellipse',
      draw: (h, z) => drawEllipse(pt(200, 200), 62, 58, 0.2, h, z, false, 1.1),
      check: (s) => {
        if (s.kind === 'ellipse') {
          expect(s.rx).toBeCloseTo(s.ry, 4);
          expect(s.rotation).toBe(0);
        }
      },
    },
    {
      name: 'horizontal ellipse snaps axis-aligned',
      kind: 'ellipse',
      draw: (h, z) => drawEllipse(pt(200, 200), 110, 55, 0.07, h, z, true),
      check: (s) => {
        if (s.kind === 'ellipse') {
          expect(s.rx).toBeGreaterThan(s.ry * 1.5);
          expect(s.rotation).toBe(0);
        }
      },
    },
    {
      name: 'tilted ellipse keeps its rotation',
      kind: 'ellipse',
      draw: (h, z) => drawEllipse(pt(200, 200), 110, 55, 0.7, h, z),
      check: (s) => {
        if (s.kind === 'ellipse') expect(Math.abs(s.rotation)).toBeGreaterThan(0.4);
      },
    },
  ];

  it.each(cases)('$name', ({ kind, hands = ALL_HANDS, draw, check }) => {
    for (const zoom of ZOOMS) {
      for (const [handName, hand] of hands) {
        const shape = recognizeShape(draw(hand, zoom), zoom);
        expect(shape?.kind, `zoom=${zoom} hand=${handName}`).toBe(kind);
        if (shape && check) check(shape, zoom);
      }
    }
  });

  it('recognizes backtrack and triangle-head arrows in every direction and long axes', () => {
    const dirs: Array<[number, number]> = [
      [180, 4],
      [-180, 0],
      [3, -170],
      [0, 170],
      [140, -120],
      [-140, 120],
    ];
    for (const zoom of ZOOMS) {
      for (const [dx, dy] of dirs) {
        for (const style of ['backtrack', 'triangle'] as const) {
          const pts = drawArrow(
            pt(200, 200),
            pt(200 + dx, 200 + dy),
            26,
            HANDS.wobbly,
            style,
            zoom,
          );
          expect(recognizeShape(pts, zoom)?.kind).toBe('arrow');
        }
      }
    }
    const axis = recognizeShape(drawArrow(pt(50, 300), pt(550, 312), 22, HANDS.wobbly), 1);
    expect(axis?.kind).toBe('arrow');
    if (axis?.kind === 'arrow') expect(axis.to.y).toBeCloseTo(axis.from.y, 4);
  });
});

describe('recognizeShape — refuses handwriting, digits, math and doodles', () => {
  it('refuses every stroke of Latin letters, digits, punctuation and math at writing size', async () => {
    const sampleText = [
      'abcdefghijklmnopqrstuvwxyz',
      'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
      '0123456789',
      '.,:;!?()[]{}/\\|-_+=<>*~&%#$@',
      '$\\alpha \\beta \\gamma \\delta \\epsilon \\zeta \\eta \\theta \\lambda \\mu \\pi \\rho \\sigma \\phi \\psi \\omega$',
      '$\\Gamma \\Delta \\Theta \\Lambda \\Pi \\Sigma \\Phi \\Psi \\Omega$',
      '$\\int_0^1 \\sqrt{x^2 + 1} \\, dx = \\frac{a + b}{c + d} \\sum_{i=1}^n \\infty \\partial \\forall \\exists \\in \\subset \\cup \\cap \\approx$',
    ].join('\n');

    for (const zoom of ZOOMS) {
      for (const letterPx of [20, 34]) {
        const { strokes } = await writeByHand(
          { kind: 'markdown', markdown: sampleText },
          { color: 'ink.default', size: 2.5 / zoom, letterHeight: letterPx / zoom },
          2000 / zoom,
        );
        expect(strokes.length).toBeGreaterThan(150);
        const hits = strokes
          .map((s) => recognizeShape(strokeToWorldFlat(s), zoom))
          .filter((r) => r !== null);
        expect(hits, `zoom=${zoom} letterPx=${letterPx}`).toEqual([]);
      }
    }
  });

  it('refuses curved and angular glyphs even when drawn 160 px tall', async () => {
    const writeHuge = (markdown: string) =>
      writeByHand(
        { kind: 'markdown', markdown },
        { color: 'ink.default', size: 3, letterHeight: 160 },
        1000,
      );
    const math =
      '\\int \\infty \\partial \\sum \\alpha \\beta \\gamma \\delta \\epsilon \\sigma \\omega \\Sigma \\Omega'
        .split(' ')
        .map((m) => `$${m}$`);

    for (const token of [...'()[]{}1235689abcdeghmnpqrsuvwyzCGJLMNSUVWZ', ...math]) {
      const { strokes } = await writeHuge(token);
      for (const s of strokes) expect(recognizeShape(strokeToWorldFlat(s), 1), token).toBeNull();
    }
    // Multi-stroke glyphs with a 100+ px bar: only a genuinely straight bar may snap to a line.
    for (const token of ['B', 'D', 'P', 'R', '7', '$\\lambda$']) {
      const { strokes } = await writeHuge(token);
      for (const s of strokes) {
        const hit = recognizeShape(strokeToWorldFlat(s), 1);
        if (hit !== null) expect(hit.kind, token).toBe('line');
      }
    }
  });

  it.each<[string, number[]]>([
    ['root sign', polyFlat([40, 150, 55, 140, 75, 200, 110, 80, 260, 80])],
    ['short 55 px division bar', drawLine(pt(100, 100), pt(155, 100), HANDS.clean)],
    ['tall parenthesis', curveFlat(30, (t) => [140 - Math.sin(t * Math.PI) * 32, 40 + t * 220])],
    [
      'tall integral',
      curveFlat(40, (t) => [140 + Math.sin(t * Math.PI * 2) * 24 + (0.5 - t) * 20, 30 + t * 240]),
    ],
    [
      'figure-8',
      curveFlat(65, (t) => [
        200 + 80 * Math.sin(2 * Math.PI * t),
        200 + 40 * Math.sin(4 * Math.PI * t),
      ]),
    ],
    [
      'spiral',
      curveFlat(80, (t, i) => [
        200 + (20 + i * 1.4) * Math.cos(4 * Math.PI * t),
        200 + (20 + i * 1.4) * Math.sin(4 * Math.PI * t),
      ]),
    ],
    [
      '5-point star',
      polyFlat(
        Array.from({ length: 11 }, (_, i) => {
          const a = (Math.PI * 2 * i) / 10 - Math.PI / 2;
          const r = i % 2 === 0 ? 110 : 42;
          return [200 + r * Math.cos(a), 200 + r * Math.sin(a)];
        }).flat(),
        8,
      ),
    ],
    ['sine wave', curveFlat(40, (_, i) => [50 + i * 7, 200 + Math.sin(i * 0.45) * 35])],
    ['half-arrow', polyFlat([50, 200, 250, 200, 215, 175])],
    ['T-shape', polyFlat([50, 200, 250, 200, 250, 165, 250, 235])],
    [
      'D-shape',
      [
        ...polyFlat([100, 100, 100, 260], 16),
        ...curveFlat(32, (_, i) => {
          const a = Math.PI / 2 - (Math.PI * (i + 1)) / 32;
          return [100 + 80 * Math.cos(a), 180 + 80 * Math.sin(a)];
        }),
      ],
    ],
  ])('refuses %s', (_, points) => {
    expect(recognizeShape(points, 1)).toBeNull();
  });
});

describe('adjustShape', () => {
  it.each<SnappedShape>([
    { initial: { kind: 'line', from: pt(10, 20), to: pt(210, 20) }, holdPoint: pt(210, 24) },
    {
      initial: { kind: 'arrow', from: pt(10, 20), to: pt(210, 20), headSize: 24 },
      holdPoint: pt(192, 32),
    },
    {
      initial: { kind: 'rectangle', center: pt(200, 150), width: 160, height: 100, rotation: 0 },
      holdPoint: pt(124, 102),
    },
    {
      initial: { kind: 'triangle', vertices: [pt(200, 80), pt(280, 220), pt(120, 220)] },
      holdPoint: pt(202, 82),
    },
    {
      initial: { kind: 'ellipse', center: pt(200, 200), rx: 80, ry: 50, rotation: 0 },
      holdPoint: pt(280, 200),
    },
  ])('produces zero jump at the hold point for $initial.kind', (snapped) => {
    expect(adjustShape(snapped, snapped.holdPoint)).toEqual(snapped.initial);
  });

  it('stretches, rotates and snaps lines, rectangles and circles from their opposite anchor', () => {
    const lineSnap: SnappedShape = {
      initial: { kind: 'line', from: pt(100, 100), to: pt(300, 100) },
      holdPoint: pt(300, 100),
    };
    expect(adjustShape(lineSnap, pt(450, 108))).toEqual({
      kind: 'line',
      from: pt(100, 100),
      to: pt(450, 100),
    });
    expect(adjustShape(lineSnap, pt(240, 240))).toEqual({
      kind: 'line',
      from: pt(100, 100),
      to: pt(240, 240),
    });

    const rectSnap: SnappedShape = {
      initial: { kind: 'rectangle', center: pt(200, 150), width: 200, height: 100, rotation: 0 },
      holdPoint: pt(100, 100),
    };
    const grownRect = adjustShape(rectSnap, pt(60, 40));
    expect(grownRect.kind).toBe('rectangle');
    if (grownRect.kind === 'rectangle') {
      const corners = rectangleCorners(
        grownRect.center,
        grownRect.width,
        grownRect.height,
        grownRect.rotation,
      );
      expect(corners[2].x).toBeCloseTo(300, 4);
      expect(corners[2].y).toBeCloseTo(200, 4);
      expect(grownRect.width).toBeCloseTo(240, 4);
      expect(grownRect.height).toBeCloseTo(160, 4);
    }
    const squared = adjustShape(rectSnap, pt(100, 5));
    if (squared.kind === 'rectangle') expect(squared.width).toBeCloseTo(squared.height, 4);

    const circleSnap: SnappedShape = {
      initial: { kind: 'ellipse', center: pt(200, 200), rx: 50, ry: 50, rotation: 0 },
      holdPoint: pt(200, 150),
    };
    expect(adjustShape(circleSnap, pt(200, 110))).toEqual({
      kind: 'ellipse',
      center: pt(200, 180),
      rx: 70,
      ry: 70,
      rotation: 0,
    });
  });
});

describe('shapeToPoints — ordinary v1.0 strokes and canvas integration', () => {
  const penStyle: StrokeStyle = {
    tool: 'pen',
    color: 'ink.blue',
    size: 4,
    simulatePressure: false,
  };
  const toStroke = (shape: CleanShape) =>
    createStrokeElement(shapeToPoints(shape, penStyle.size), penStyle);

  it('produces valid v1.0 strokes with even pressure that hit-test, erase, lasso and cluster', () => {
    const line = toStroke({ kind: 'line', from: pt(50, 100), to: pt(350, 100) });
    const arrow = toStroke({ kind: 'arrow', from: pt(50, 180), to: pt(300, 180), headSize: 22 });
    const rect = toStroke({
      kind: 'rectangle',
      center: pt(250, 350),
      width: 220,
      height: 140,
      rotation: 0,
    });
    const tri = toStroke({ kind: 'triangle', vertices: [pt(200, 500), pt(320, 660), pt(80, 660)] });
    const circle = toStroke({ kind: 'ellipse', center: pt(520, 350), rx: 80, ry: 80, rotation: 0 });
    const strokes = [line, arrow, rect, tri, circle];
    const scene = {
      ...createEmptyScene(),
      elements: Object.fromEntries(strokes.map((s) => [s.id, s])),
      order: strokes.map((s) => s.id),
    };

    expect(readScene(JSON.parse(JSON.stringify(scene))).order).toHaveLength(strokes.length);
    for (const stroke of strokes) {
      expect(isCanvasElement(stroke)).toBe(true);
      expect(stroke.simulatePressure).toBe(false);
      forEachSample(stroke.points, (_, __, pressure) => expect(pressure).toBe(SHAPE_PRESSURE));
      expect(strokeOutline(stroke.points, stroke).length).toBeGreaterThan(8);
    }

    expect(inkWidth(line)).toBeCloseTo(penStyle.size, 0);
    expect(elementAtPoint(scene, pt(200, 100), 6)?.id).toBe(line.id);
    expect(marksAlongPath(scene, pt(200, 80), pt(200, 120), 6)).toContain(line.id);
    expect(
      elementsInLasso(scene, [pt(420, 250), pt(620, 250), pt(620, 450), pt(420, 450)]),
    ).toEqual([circle.id]);

    const label = createStrokeElement([510, 350, 0.5, 530, 350, 0.5], penStyle);
    const [cluster, ...rest] = clusterStrokes([circle, label]);
    expect(rest).toEqual([]);
    expect(cluster?.elementIds).toHaveLength(2);
  });
});
