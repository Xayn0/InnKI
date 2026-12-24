import { describe, expect, it } from 'vitest';
import { writeByHand } from '@/features/handwriting';
import { clusterStrokes } from '../layout/clusterStrokes';
import { distance } from '../model/geometry';
import { elementAtPoint, elementsInLasso, marksAlongPath } from '../model/hitTest';
import { inkWidth } from '../model/inkWidth';
import { createStrokeElement, strokeOutline, type StrokeStyle } from '../model/stroke';
import { createEmptyScene, type Point, type StrokeElement } from '../model/types';
import { isCanvasElement, readScene } from '../model/validation';
import { adjustShape } from './adjustShape';
import { rectangleCorners } from './geometry';
import { recognizeShape } from './recognizeShape';
import { SHAPE_PRESSURE, shapeToPoints } from './renderShape';
import type { CleanShape, SnappedShape } from './types';

/* ---------------------------------- Synthetic hand generators --------------------------------- */

/** Deterministic PRNG so synthetic hand tests are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface HandStyle {
  /** Noise amplitude as a fraction of characteristic shape size. */
  wobble: number;
  /** Samples per edge (low = fast swipe, high = slow careful draw). */
  samplesPerEdge: number;
  /** Fraction of path added past the start on closed shapes (negative = gap). */
  closure?: number;
  /** Extra jitter points appended at the end to simulate holding still for 0.6 s. */
  holdJitter?: number;
  seed?: number;
}

const HANDS = {
  clean: { wobble: 0.005, samplesPerEdge: 20, seed: 1 },
  wobbly: { wobble: 0.025, samplesPerEdge: 24, holdJitter: 8, seed: 2 },
  fast: { wobble: 0.015, samplesPerEdge: 6, closure: -0.05, seed: 3 },
  overshoot: { wobble: 0.018, samplesPerEdge: 18, closure: 0.08, holdJitter: 6, seed: 4 },
} satisfies Record<string, HandStyle>;

function toFlat(points: readonly Point[], pressure = 0.6): number[] {
  return points.flatMap(({ x, y }) => [x, y, pressure]);
}

function jitterPath(points: readonly Point[], scale: number, hand: HandStyle, zoom = 1): number[] {
  const rand = mulberry32(hand.seed ?? 42);
  // Real hand wobble is smooth low-frequency sway plus light sensor jitter.
  const n = Math.max(1, points.length - 1);
  const phaseX = rand() * Math.PI * 2;
  const phaseY = rand() * Math.PI * 2;
  const out: Point[] = points.map((p, index) => {
    const t = index / n;
    const swayX = Math.sin(t * Math.PI * 3 + phaseX) * hand.wobble * scale * 0.7;
    const swayY = Math.sin(t * Math.PI * 3 + phaseY) * hand.wobble * scale * 0.7;
    const jitter = hand.wobble * scale * 0.25;
    return {
      x: p.x + swayX + (rand() - 0.5) * 2 * jitter,
      y: p.y + swayY + (rand() - 0.5) * 2 * jitter,
    };
  });
  const last = out.at(-1);
  if (last && hand.holdJitter) {
    const jitter = 2 / zoom;
    for (let i = 0; i < hand.holdJitter; i += 1) {
      out.push({ x: last.x + (rand() - 0.5) * jitter, y: last.y + (rand() - 0.5) * jitter });
    }
  }
  return toFlat(out);
}

function samplePolyline(vertices: readonly Point[], perEdge: number): Point[] {
  const out: Point[] = [];
  for (let e = 0; e + 1 < vertices.length; e += 1) {
    const a = vertices[e]!;
    const b = vertices[e + 1]!;
    for (let i = e === 0 ? 0 : 1; i <= perEdge; i += 1) {
      const t = i / perEdge;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

function drawLine(from: Point, to: Point, hand: HandStyle, zoom = 1): number[] {
  const len = distance(from, to);
  return jitterPath(samplePolyline([from, to], hand.samplesPerEdge), len, hand, zoom);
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
  const angle = (30 * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const w1: Point = {
    x: to.x - headSize * (ux * cos - uy * sin),
    y: to.y - headSize * (uy * cos + ux * sin),
  };
  const w2: Point = {
    x: to.x - headSize * (ux * cos + uy * sin),
    y: to.y - headSize * (uy * cos - ux * sin),
  };
  const verts = style === 'backtrack' ? [from, to, w1, to, w2] : [from, to, w1, w2, to];
  const perEdge = Math.max(4, Math.round(hand.samplesPerEdge / 2));
  const shaft = samplePolyline([from, to], perEdge * 2);
  const head = samplePolyline(verts.slice(1), perEdge).slice(1);
  // Wobble the shaft proportional to shaft length and the arrowhead proportional to head size.
  const shaftFlat = jitterPath(shaft, len, { ...hand, holdJitter: 0 }, zoom);
  const shaftEnd = { x: shaftFlat.at(-3)!, y: shaftFlat.at(-2)! };
  const shiftedHead = head.map((p) => ({ x: p.x + shaftEnd.x - to.x, y: p.y + shaftEnd.y - to.y }));
  const headFlat = jitterPath(
    shiftedHead,
    headSize * 2,
    { ...hand, seed: (hand.seed ?? 1) + 99 },
    zoom,
  );
  return [...shaftFlat, ...headFlat];
}

function drawPolygon(
  vertices: readonly Point[],
  hand: HandStyle,
  zoom = 1,
  reverse = false,
): number[] {
  const ordered = reverse ? vertices.toReversed() : vertices.slice();
  const closed = [...ordered, ordered[0]!];
  const pts = samplePolyline(closed, hand.samplesPerEdge);
  const closure = hand.closure ?? 0;
  let adjusted = pts;
  if (closure < 0) {
    const drop = Math.max(1, Math.round(pts.length * Math.abs(closure)));
    adjusted = pts.slice(0, pts.length - drop);
  } else if (closure > 0) {
    const extra = Math.max(1, Math.round(pts.length * closure));
    adjusted = [...pts, ...pts.slice(1, 1 + extra)];
  }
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
  const closure = hand.closure ?? 0;
  const sweep = 2 * Math.PI * (1 + closure) * (reverse ? -1 : 1);
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const a = startAngle + (sweep * i) / steps;
    const lx = rx * Math.cos(a);
    const ly = ry * Math.sin(a);
    pts.push({ x: center.x + lx * cos - ly * sin, y: center.y + lx * sin + ly * cos });
  }
  return jitterPath(pts, Math.min(rx, ry) * 2, hand, zoom);
}

function strokeToWorldFlat(stroke: StrokeElement): number[] {
  const out: number[] = [];
  for (let i = 0; i + 2 < stroke.points.length; i += 3) {
    out.push(stroke.x + stroke.points[i]!, stroke.y + stroke.points[i + 1]!, stroke.points[i + 2]!);
  }
  return out;
}

/* ------------------------------------- Shape recognition -------------------------------------- */

describe('recognizeShape — lines', () => {
  it.each([0.15, 1, 8])('recognizes horizontal, vertical and diagonal lines at zoom %s', (zoom) => {
    const s = 1 / zoom;
    for (const hand of Object.values(HANDS)) {
      // Slightly tilted horizontal (3°): snaps perfectly horizontal.
      const hPts = drawLine({ x: 100 * s, y: 100 * s }, { x: 320 * s, y: 110 * s }, hand, zoom);
      const h = recognizeShape(hPts, zoom);
      expect(h?.kind).toBe('line');
      if (h?.kind === 'line') expect(h.to.y).toBeCloseTo(h.from.y, 4);

      // Slightly tilted vertical (3°): snaps perfectly vertical.
      const vPts = drawLine({ x: 100 * s, y: 100 * s }, { x: 108 * s, y: 310 * s }, hand, zoom);
      const v = recognizeShape(vPts, zoom);
      expect(v?.kind).toBe('line');
      if (v?.kind === 'line') expect(v.to.x).toBeCloseTo(v.from.x, 4);

      // Diagonal (35°): stays diagonal.
      const dPts = drawLine({ x: 50 * s, y: 50 * s }, { x: 250 * s, y: 190 * s }, hand, zoom);
      const d = recognizeShape(dPts, zoom);
      expect(d?.kind).toBe('line');
      if (d?.kind === 'line') {
        expect(Math.abs(d.to.x - d.from.x)).toBeGreaterThan(150 * s);
        expect(Math.abs(d.to.y - d.from.y)).toBeGreaterThan(100 * s);
      }
    }
  });

  it('recognizes both small (90 px) and huge (900 px) lines', () => {
    const small = recognizeShape(drawLine({ x: 0, y: 0 }, { x: 90, y: 2 }, HANDS.clean), 1);
    const huge = recognizeShape(drawLine({ x: 0, y: 0 }, { x: 900, y: 8 }, HANDS.wobbly), 1);
    expect(small?.kind).toBe('line');
    expect(huge?.kind).toBe('line');
  });
});

describe('recognizeShape — arrows', () => {
  it.each([0.15, 1, 8])('recognizes backtrack and triangle-head arrows at zoom %s', (zoom) => {
    const s = 1 / zoom;
    const dirs: Point[] = [
      { x: 180, y: 4 },
      { x: -180, y: 0 },
      { x: 3, y: -170 },
      { x: 0, y: 170 },
      { x: 140, y: -120 },
      { x: -140, y: 120 },
    ];
    for (const dir of dirs) {
      for (const style of ['backtrack', 'triangle'] as const) {
        const pts = drawArrow(
          { x: 200 * s, y: 200 * s },
          { x: (200 + dir.x) * s, y: (200 + dir.y) * s },
          26 * s,
          HANDS.wobbly,
          style,
          zoom,
        );
        const shape = recognizeShape(pts, zoom);
        expect(shape?.kind).toBe('arrow');
      }
    }
  });

  it('recognizes a long axis with a compact arrowhead and snaps near-horizontal shafts', () => {
    const pts = drawArrow({ x: 50, y: 300 }, { x: 550, y: 312 }, 22, HANDS.wobbly, 'backtrack');
    const shape = recognizeShape(pts, 1);
    expect(shape?.kind).toBe('arrow');
    if (shape?.kind === 'arrow') expect(shape.to.y).toBeCloseTo(shape.from.y, 4);
  });
});

describe('recognizeShape — rectangles and squares', () => {
  it.each([0.15, 1, 8])('recognizes rectangles, squares and tilted boxes at zoom %s', (zoom) => {
    const s = 1 / zoom;
    for (const [name, hand] of Object.entries(HANDS)) {
      // Axis-aligned wide rectangle (clockwise and counter-clockwise).
      for (const reverse of [false, true]) {
        const corners = rectangleCorners({ x: 200 * s, y: 160 * s }, 200 * s, 110 * s, 0.06);
        const rect = recognizeShape(drawPolygon(corners, hand, zoom, reverse), zoom);
        expect(rect?.kind, `${name} reverse=${reverse}`).toBe('rectangle');
        if (rect?.kind === 'rectangle') {
          expect(rect.rotation).toBeCloseTo(0, 4);
          expect(rect.width).toBeGreaterThan(rect.height * 1.4);
        }
      }

      // Near-square snaps to equal width and height.
      const sqCorners = rectangleCorners({ x: 150 * s, y: 150 * s }, 120 * s, 112 * s, 0);
      const sq = recognizeShape(drawPolygon(sqCorners, hand, zoom), zoom);
      expect(sq?.kind, `${name} square`).toBe('rectangle');
      if (sq?.kind === 'rectangle') {
        expect(sq.width).toBeCloseTo(sq.height, 4);
      }

      // Deliberately tilted 38° rectangle keeps its tilt.
      const tiltedCorners = rectangleCorners({ x: 200 * s, y: 200 * s }, 180 * s, 100 * s, 0.66);
      const tilted = recognizeShape(drawPolygon(tiltedCorners, hand, zoom), zoom);
      expect(tilted?.kind, `${name} tilted`).toBe('rectangle');
      if (tilted?.kind === 'rectangle') {
        expect(Math.abs(tilted.rotation)).toBeGreaterThan(0.4);
      }
    }
  });
});

describe('recognizeShape — triangles', () => {
  it.each([0.15, 1, 8])('recognizes equilateral, right and obtuse triangles at zoom %s', (zoom) => {
    const s = 1 / zoom;
    const cases: Array<[string, [Point, Point, Point]]> = [
      [
        'equilateral',
        [
          { x: 200 * s, y: 80 * s },
          { x: 290 * s, y: 230 * s },
          { x: 110 * s, y: 235 * s },
        ],
      ],
      [
        'right',
        [
          { x: 100 * s, y: 100 * s },
          { x: 103 * s, y: 240 * s },
          { x: 260 * s, y: 243 * s },
        ],
      ],
      [
        'obtuse',
        [
          { x: 80 * s, y: 220 * s },
          { x: 200 * s, y: 140 * s },
          { x: 340 * s, y: 222 * s },
        ],
      ],
    ];
    for (const [label, verts] of cases) {
      for (const hand of [HANDS.clean, HANDS.wobbly, HANDS.overshoot]) {
        const tri = recognizeShape(drawPolygon(verts, hand, zoom), zoom);
        expect(tri?.kind, `${label} zoom=${zoom}`).toBe('triangle');
      }
    }
  });
});

describe('recognizeShape — ellipses and circles', () => {
  it.each([0.15, 1, 8])('recognizes circles, ellipses and tilted ovals at zoom %s', (zoom) => {
    const s = 1 / zoom;
    for (const [name, hand] of Object.entries(HANDS)) {
      // Near-circle snaps to a perfect circle (rx === ry, rotation === 0).
      const cPts = drawEllipse(
        { x: 200 * s, y: 200 * s },
        62 * s,
        58 * s,
        0.2,
        hand,
        zoom,
        false,
        1.1,
      );
      const circle = recognizeShape(cPts, zoom);
      expect(circle?.kind, `${name} circle`).toBe('ellipse');
      if (circle?.kind === 'ellipse') {
        expect(circle.rx).toBeCloseTo(circle.ry, 4);
        expect(circle.rotation).toBe(0);
      }

      // Horizontal ellipse stays an ellipse and snaps axis-aligned.
      const ePts = drawEllipse({ x: 200 * s, y: 200 * s }, 110 * s, 55 * s, 0.07, hand, zoom, true);
      const ellipse = recognizeShape(ePts, zoom);
      expect(ellipse?.kind, `${name} ellipse`).toBe('ellipse');
      if (ellipse?.kind === 'ellipse') {
        expect(ellipse.rx).toBeGreaterThan(ellipse.ry * 1.5);
        expect(ellipse.rotation).toBe(0);
      }

      // Tilted ellipse (40°) keeps its rotation.
      const tPts = drawEllipse({ x: 200 * s, y: 200 * s }, 110 * s, 55 * s, 0.7, hand, zoom);
      const tilted = recognizeShape(tPts, zoom);
      expect(tilted?.kind, `${name} tilted`).toBe('ellipse');
      if (tilted?.kind === 'ellipse') {
        expect(Math.abs(tilted.rotation)).toBeGreaterThan(0.4);
      }
    }
  });
});

/* ---------------------------------- Handwriting & refusal ------------------------------------- */

describe('recognizeShape — refuses handwriting, digits and math symbols', () => {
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

    for (const zoom of [0.15, 1, 8]) {
      for (const letterPx of [20, 34]) {
        const { strokes } = await writeByHand(
          { kind: 'markdown', markdown: sampleText },
          { color: 'ink.default', size: 2.5 / zoom, letterHeight: letterPx / zoom },
          2000 / zoom,
        );
        expect(strokes.length).toBeGreaterThan(150);
        const falsePositives = strokes
          .map((stroke) => recognizeShape(strokeToWorldFlat(stroke), zoom))
          .filter((result) => result !== null);
        expect(falsePositives, `zoom=${zoom} letterPx=${letterPx}`).toEqual([]);
      }
    }
  });

  it('refuses long brackets, integrals, root signs, division bars and tall "1"s even when huge', async () => {
    // Single-stroke curved/angular glyphs must ALL return null even when drawn huge (160 px tall).
    const hugeSingleStroke = [
      '(',
      ')',
      '[',
      ']',
      '{',
      '}',
      '1',
      '2',
      '3',
      '5',
      '6',
      '8',
      '9',
      'a',
      'b',
      'c',
      'd',
      'e',
      'g',
      'h',
      'm',
      'n',
      'p',
      'q',
      'r',
      's',
      'u',
      'v',
      'w',
      'y',
      'z',
      'C',
      'G',
      'J',
      'L',
      'M',
      'N',
      'S',
      'U',
      'V',
      'W',
      'Z',
      '$\\int$',
      '$\\infty$',
      '$\\partial$',
      '$\\sum$',
      '$\\alpha$',
      '$\\beta$',
      '$\\gamma$',
      '$\\delta$',
      '$\\epsilon$',
      '$\\sigma$',
      '$\\omega$',
      '$\\Sigma$',
      '$\\Omega$',
    ];
    for (const token of hugeSingleStroke) {
      const { strokes } = await writeByHand(
        { kind: 'markdown', markdown: token },
        { color: 'ink.default', size: 3, letterHeight: 160 },
        1000,
      );
      for (const stroke of strokes) {
        const result = recognizeShape(strokeToWorldFlat(stroke), 1);
        expect(result, `token=${token}`).toBeNull();
      }
    }

    // Multi-stroke glyphs that contain a 100+ px straight bar: their curved/hooked strokes
    // must still be refused (only a genuinely long straight bar may become a line).
    for (const token of ['B', 'D', 'P', 'R', '7', '$\\lambda$']) {
      const { strokes } = await writeByHand(
        { kind: 'markdown', markdown: token },
        { color: 'ink.default', size: 3, letterHeight: 160 },
        1000,
      );
      for (const stroke of strokes) {
        const result = recognizeShape(strokeToWorldFlat(stroke), 1);
        if (result !== null) expect(result.kind, `token=${token}`).toBe('line');
      }
    }

    // Explicit single-stroke root sign √ (200 px wide): must stay ink.
    const rootSign = samplePolyline(
      [
        { x: 40, y: 150 },
        { x: 55, y: 140 },
        { x: 75, y: 200 },
        { x: 110, y: 80 },
        { x: 260, y: 80 },
      ],
      10,
    );
    expect(recognizeShape(toFlat(rootSign), 1)).toBeNull();

    // Short division bar (55 px): must stay ink.
    expect(
      recognizeShape(drawLine({ x: 100, y: 100 }, { x: 155, y: 100 }, HANDS.clean), 1),
    ).toBeNull();

    // Long curved parenthesis (220 px tall): must stay ink.
    const longParen: Point[] = Array.from({ length: 30 }, (_, i) => {
      const t = i / 29;
      const y = 40 + t * 220;
      const x = 140 - Math.sin(t * Math.PI) * 32;
      return { x, y };
    });
    expect(recognizeShape(toFlat(longParen), 1)).toBeNull();

    // Long integral sign (240 px tall): must stay ink.
    const longIntegral: Point[] = Array.from({ length: 40 }, (_, i) => {
      const t = i / 39;
      const y = 30 + t * 240;
      const x = 140 + Math.sin(t * Math.PI * 2) * 24 + (0.5 - t) * 20;
      return { x, y };
    });
    expect(recognizeShape(toFlat(longIntegral), 1)).toBeNull();
  });

  it('refuses ambiguous doodles: figure-8, spiral, star, sine wave, half-arrow, T-shape, D-shape', () => {
    // Figure-8.
    const fig8 = Array.from({ length: 65 }, (_, i) => {
      const t = (2 * Math.PI * i) / 64;
      return { x: 200 + 80 * Math.sin(t), y: 200 + 80 * Math.sin(2 * t) * 0.5 };
    });
    expect(recognizeShape(toFlat(fig8), 1)).toBeNull();

    // Spiral (2 turns).
    const spiral = Array.from({ length: 80 }, (_, i) => {
      const t = (4 * Math.PI * i) / 79;
      const r = 20 + i * 1.4;
      return { x: 200 + r * Math.cos(t), y: 200 + r * Math.sin(t) };
    });
    expect(recognizeShape(toFlat(spiral), 1)).toBeNull();

    // 5-point concave star.
    const starVerts = Array.from({ length: 11 }, (_, i) => {
      const a = (Math.PI * 2 * i) / 10 - Math.PI / 2;
      const r = i % 2 === 0 ? 110 : 42;
      return { x: 200 + r * Math.cos(a), y: 200 + r * Math.sin(a) };
    });
    expect(recognizeShape(toFlat(samplePolyline(starVerts, 8)), 1)).toBeNull();

    // Sine wave.
    const wave = Array.from({ length: 40 }, (_, i) => ({
      x: 50 + i * 7,
      y: 200 + Math.sin(i * 0.45) * 35,
    }));
    expect(recognizeShape(toFlat(wave), 1)).toBeNull();

    // Half-arrow (looks like a 7 or 1): must not become an arrow or line.
    const halfArrow = samplePolyline(
      [
        { x: 50, y: 200 },
        { x: 250, y: 200 },
        { x: 215, y: 175 },
      ],
      10,
    );
    expect(recognizeShape(toFlat(halfArrow), 1)).toBeNull();

    // T-shape (perpendicular bar at end of shaft): must not become an arrow.
    const tShape = samplePolyline(
      [
        { x: 50, y: 200 },
        { x: 250, y: 200 },
        { x: 250, y: 165 },
        { x: 250, y: 235 },
      ],
      10,
    );
    expect(recognizeShape(toFlat(tShape), 1)).toBeNull();

    // Closed D-shape (flat left wall + round right semicircle): must not become rect or ellipse.
    const dShape: Point[] = [
      ...samplePolyline(
        [
          { x: 100, y: 100 },
          { x: 100, y: 260 },
        ],
        16,
      ),
      ...Array.from({ length: 32 }, (_, i) => {
        const a = Math.PI / 2 - (Math.PI * (i + 1)) / 32;
        return { x: 100 + 80 * Math.cos(a), y: 180 + 80 * Math.sin(a) };
      }),
    ];
    expect(recognizeShape(toFlat(dShape), 1)).toBeNull();
  });
});

/* ------------------------------------ Shape adjustment ---------------------------------------- */

describe('adjustShape', () => {
  it('produces zero jump at the hold point for every shape', () => {
    const cases: SnappedShape[] = [
      {
        initial: { kind: 'line', from: { x: 10, y: 20 }, to: { x: 210, y: 20 } },
        holdPoint: { x: 210, y: 24 },
      },
      {
        initial: { kind: 'arrow', from: { x: 10, y: 20 }, to: { x: 210, y: 20 }, headSize: 24 },
        holdPoint: { x: 192, y: 32 },
      },
      {
        initial: {
          kind: 'rectangle',
          center: { x: 200, y: 150 },
          width: 160,
          height: 100,
          rotation: 0,
        },
        holdPoint: { x: 124, y: 102 },
      },
      {
        initial: {
          kind: 'triangle',
          vertices: [
            { x: 200, y: 80 },
            { x: 280, y: 220 },
            { x: 120, y: 220 },
          ],
        },
        holdPoint: { x: 202, y: 82 },
      },
      {
        initial: { kind: 'ellipse', center: { x: 200, y: 200 }, rx: 80, ry: 50, rotation: 0 },
        holdPoint: { x: 280, y: 200 },
      },
    ];
    for (const snapped of cases) {
      expect(adjustShape(snapped, snapped.holdPoint)).toEqual(snapped.initial);
    }
  });

  it('turns and stretches a line and snaps near horizontal/vertical', () => {
    const snapped: SnappedShape = {
      initial: { kind: 'line', from: { x: 100, y: 100 }, to: { x: 300, y: 100 } },
      holdPoint: { x: 300, y: 100 },
    };
    const stretched = adjustShape(snapped, { x: 450, y: 108 });
    expect(stretched).toEqual({ kind: 'line', from: { x: 100, y: 100 }, to: { x: 450, y: 100 } });

    const rotated = adjustShape(snapped, { x: 240, y: 240 });
    expect(rotated).toEqual({ kind: 'line', from: { x: 100, y: 100 }, to: { x: 240, y: 240 } });
  });

  it('grows a rectangle from its opposite corner and snaps near squares', () => {
    const initial: Extract<CleanShape, { kind: 'rectangle' }> = {
      kind: 'rectangle',
      center: { x: 200, y: 150 },
      width: 200,
      height: 100,
      rotation: 0,
    };
    // Held near top-left (100, 100) -> opposite corner is bottom-right (300, 200).
    const adjusted = adjustShape({ initial, holdPoint: { x: 100, y: 100 } }, { x: 60, y: 40 });
    expect(adjusted.kind).toBe('rectangle');
    if (adjusted.kind === 'rectangle') {
      const corners = rectangleCorners(
        adjusted.center,
        adjusted.width,
        adjusted.height,
        adjusted.rotation,
      );
      // Bottom-right corner stays anchored at (300, 200).
      expect(corners[2].x).toBeCloseTo(300, 4);
      expect(corners[2].y).toBeCloseTo(200, 4);
      expect(adjusted.width).toBeCloseTo(240, 4);
      expect(adjusted.height).toBeCloseTo(160, 4);
    }

    // Dragging near equal dimensions snaps to a square.
    const squared = adjustShape({ initial, holdPoint: { x: 100, y: 100 } }, { x: 100, y: 5 });
    expect(squared.kind).toBe('rectangle');
    if (squared.kind === 'rectangle') {
      expect(squared.width).toBeCloseTo(squared.height, 4);
    }
  });

  it('grows a circle from its opposite side without collapsing width', () => {
    const initial: Extract<CleanShape, { kind: 'ellipse' }> = {
      kind: 'ellipse',
      center: { x: 200, y: 200 },
      rx: 50,
      ry: 50,
      rotation: 0,
    };
    // Held at 12 o'clock (200, 150) -> opposite pole is 6 o'clock (200, 250).
    const grown = adjustShape({ initial, holdPoint: { x: 200, y: 150 } }, { x: 200, y: 110 });
    expect(grown).toEqual({
      kind: 'ellipse',
      center: { x: 200, y: 180 },
      rx: 70,
      ry: 70,
      rotation: 0,
    });
  });
});

/* ------------------------------ Output format & canvas integration ---------------------------- */

describe('shapeToPoints — ordinary ink, v1.0 schema and canvas layout', () => {
  const penStyle: StrokeStyle = {
    tool: 'pen',
    color: 'ink.blue',
    size: 4,
    simulatePressure: false,
  };

  const ALL_SHAPES: CleanShape[] = [
    { kind: 'line', from: { x: 50, y: 100 }, to: { x: 350, y: 100 } },
    { kind: 'arrow', from: { x: 50, y: 180 }, to: { x: 300, y: 180 }, headSize: 22 },
    { kind: 'rectangle', center: { x: 250, y: 350 }, width: 220, height: 140, rotation: 0 },
    {
      kind: 'triangle',
      vertices: [
        { x: 200, y: 500 },
        { x: 320, y: 660 },
        { x: 80, y: 660 },
      ],
    },
    { kind: 'ellipse', center: { x: 520, y: 350 }, rx: 80, ry: 80, rotation: 0 },
  ];

  it('creates valid v1.0 strokes with even pressure that can be rendered, hit-tested, erased and lassoed', () => {
    const strokes = ALL_SHAPES.map((shape) =>
      createStrokeElement(shapeToPoints(shape, penStyle.size), penStyle),
    );
    const scene = {
      ...createEmptyScene(),
      elements: Object.fromEntries(strokes.map((s) => [s.id, s])),
      order: strokes.map((s) => s.id),
    };
    const roundTripped = readScene(JSON.parse(JSON.stringify(scene)));
    expect(roundTripped.order).toHaveLength(strokes.length);

    for (const stroke of strokes) {
      expect(isCanvasElement(stroke)).toBe(true);
      expect(stroke.simulatePressure).toBe(false);
      // Every sample uses even neutral pressure.
      for (let i = 2; i < stroke.points.length; i += 3) {
        expect(stroke.points[i]).toBe(SHAPE_PRESSURE);
      }
      expect(strokeOutline(stroke.points, stroke).length).toBeGreaterThan(8);
    }

    // Line has even ink thickness close to pen size.
    expect(inkWidth(strokes[0]!)).toBeCloseTo(penStyle.size, 0);

    // Hit-test, erase and lasso work identically to hand-drawn strokes.
    expect(elementAtPoint(scene, { x: 200, y: 100 }, 6)?.id).toBe(strokes[0]!.id);
    expect(marksAlongPath(scene, { x: 200, y: 80 }, { x: 200, y: 120 }, 6)).toContain(
      strokes[0]!.id,
    );
    const loopAroundCircle: Point[] = [
      { x: 420, y: 250 },
      { x: 620, y: 250 },
      { x: 620, y: 450 },
      { x: 420, y: 450 },
    ];
    expect(elementsInLasso(scene, loopAroundCircle)).toEqual([strokes[4]!.id]);

    // Clean circle around a node label clusters with the label inside it (graph node).
    const labelStroke = createStrokeElement([510, 350, 0.5, 530, 350, 0.5], penStyle);
    const clusters = clusterStrokes([strokes[4]!, labelStroke]);
    expect(clusters).toHaveLength(1);
    expect(clusters[0]!.elementIds).toHaveLength(2);
  });
});
