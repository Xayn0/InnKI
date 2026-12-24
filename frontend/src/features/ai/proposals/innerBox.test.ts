import { describe, expect, it } from 'vitest';
import type { Rect, StrokeElement } from '@/features/canvas';
import { rect, sceneOf } from '../testing/fixtures';
import { enclosingInterior, innerBoxOf } from './innerBox';

/** Builds a stroke element from absolute world points `[x, y, x, y, ...]`. */
function polyStroke(id: string, coords: Array<[number, number]>, size = 4): StrokeElement {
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
  steps = 20,
): Array<[number, number]> {
  return Array.from({ length: steps + 1 }, (_, i) => [
    x1 + ((x2 - x1) * i) / steps,
    y1 + ((y2 - y1) * i) / steps,
  ]);
}

function expectStrictlyInside(inner: Rect, outer: Rect): void {
  expect(inner.x).toBeGreaterThan(outer.x);
  expect(inner.y).toBeGreaterThan(outer.y);
  expect(inner.x + inner.width).toBeLessThan(outer.x + outer.width);
  expect(inner.y + inner.height).toBeLessThan(outer.y + outer.height);
}

describe('innerBoxOf', () => {
  it('insets cleanly inside a single closed hand-drawn rectangle stroke', () => {
    const outer = rect(100, 100, 400, 200);
    const closed = polyStroke('rect', [
      ...linePoints(100, 100, 500, 100),
      ...linePoints(500, 100, 500, 300),
      ...linePoints(500, 300, 100, 300),
      ...linePoints(100, 300, 100, 100),
    ]);
    const inner = innerBoxOf(outer, sceneOf(closed));
    expectStrictlyInside(inner, outer);
    expect(inner.x).toBeGreaterThanOrEqual(112);
    expect(inner.y).toBeGreaterThanOrEqual(112);
    expect(inner.x + inner.width).toBeLessThanOrEqual(488);
    expect(inner.y + inner.height).toBeLessThanOrEqual(288);
  });

  it('stays above a downward-sloping bottom border in a 4-stroke rectangle', () => {
    const outer = rect(100, 100, 500, 260);
    const top = polyStroke('top', linePoints(100, 100, 600, 100));
    const right = polyStroke('right', linePoints(600, 100, 600, 360));
    // Bottom edge slopes from y=300 on the left down to y=360 on the right.
    const bottom = polyStroke('bottom', linePoints(100, 300, 600, 360));
    const left = polyStroke('left', linePoints(100, 100, 100, 300));
    const inner = innerBoxOf(outer, sceneOf(top, right, bottom, left));
    expectStrictlyInside(inner, outer);
    // At 20% from the left (x=200), the bottom border is at y=312; inner must stay above it.
    expect(inner.y + inner.height).toBeLessThan(312);
  });

  it('clears header text merged into the same container rect', () => {
    const outer = rect(100, 100, 400, 300);
    const header = polyStroke('header', linePoints(120, 130, 420, 130), 4);
    const top = polyStroke('top', linePoints(100, 170, 500, 170), 4);
    const right = polyStroke('right', linePoints(500, 170, 500, 400), 4);
    const bottom = polyStroke('bottom', linePoints(100, 400, 500, 400), 4);
    const left = polyStroke('left', linePoints(100, 170, 100, 400), 4);
    const inner = innerBoxOf(outer, sceneOf(header, top, right, bottom, left));
    expect(inner.y).toBeGreaterThan(174);
    expect(inner.y + inner.height).toBeLessThan(396);
  });

  it('finds an inscribed interior inside a hand-drawn circle', () => {
    const cx = 300;
    const cy = 250;
    const r = 100;
    const circle = polyStroke(
      'circle',
      Array.from({ length: 48 }, (_, i) => {
        const a = (i / 48) * Math.PI * 2;
        return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as [number, number];
      }),
    );
    const outer = rect(cx - r, cy - r, r * 2, r * 2);
    const inner = innerBoxOf(outer, sceneOf(circle));
    expectStrictlyInside(inner, outer);
    expect(inner.width).toBeGreaterThan(80);
    expect(inner.height).toBeGreaterThan(80);
  });

  it('falls back to a simple inset on an empty blank area', () => {
    const outer = rect(200, 200, 300, 160);
    const inner = innerBoxOf(outer, sceneOf());
    expectStrictlyInside(inner, outer);
    expect(inner.width).toBeGreaterThan(240);
    expect(inner.height).toBeGreaterThan(120);
  });

  it('never returns negative dimensions for tiny boxes', () => {
    const tiny = rect(10, 10, 4, 4);
    const inner = innerBoxOf(tiny, sceneOf());
    expect(inner.width).toBeGreaterThanOrEqual(1);
    expect(inner.height).toBeGreaterThanOrEqual(1);
  });

  it('finds the rectangle interior even when tall header content fills the top half', () => {
    // Top shape fills y=0..200; rectangle sits below it at y=240..420.
    const outer = rect(100, 0, 400, 420);
    const headerTop = polyStroke('h1', linePoints(120, 30, 460, 30), 4);
    const headerMid = polyStroke('h2', linePoints(120, 110, 460, 110), 4);
    const headerBot = polyStroke('h3', linePoints(120, 190, 460, 190), 4);
    const top = polyStroke('top', linePoints(100, 240, 500, 240), 4);
    const right = polyStroke('right', linePoints(500, 240, 500, 420), 4);
    const bottom = polyStroke('bottom', linePoints(100, 420, 500, 420), 4);
    const left = polyStroke('left', linePoints(100, 240, 100, 420), 4);
    const inner = innerBoxOf(
      outer,
      sceneOf(headerTop, headerMid, headerBot, top, right, bottom, left),
    );
    expect(inner.y).toBeGreaterThan(244);
    expect(inner.y + inner.height).toBeLessThan(416);
  });

  it('tightens horizontally to a narrower rectangle below a wider header', () => {
    const outer = rect(100, 100, 600, 320);
    const wideHeader = polyStroke('header', linePoints(100, 130, 700, 130), 4);
    const top = polyStroke('top', linePoints(200, 200, 560, 200), 4);
    const right = polyStroke('right', linePoints(560, 200, 560, 420), 4);
    const bottom = polyStroke('bottom', linePoints(200, 420, 560, 420), 4);
    const left = polyStroke('left', linePoints(200, 200, 200, 420), 4);
    const inner = innerBoxOf(outer, sceneOf(wideHeader, top, right, bottom, left));
    expect(inner.x).toBeGreaterThan(204);
    expect(inner.x + inner.width).toBeLessThan(556);
    expect(inner.y).toBeGreaterThan(204);
    expect(inner.y + inner.height).toBeLessThan(416);
  });
});

describe('enclosingInterior', () => {
  it('detects a single closed rectangle enclosing replaced content', () => {
    const outer = rect(100, 100, 400, 220);
    const frame = polyStroke('frame', [
      ...linePoints(100, 100, 500, 100),
      ...linePoints(500, 100, 500, 320),
      ...linePoints(500, 320, 100, 320),
      ...linePoints(100, 320, 100, 100),
    ]);
    const poem = polyStroke('poem', linePoints(160, 180, 420, 220));
    const inner = enclosingInterior(poem, ['poem'], sceneOf(frame, poem));
    expect(inner).not.toBeNull();
    expectStrictlyInside(inner!, outer);
  });

  it('detects a 4-stroke rectangle with slanted bottom and merged header above it', () => {
    const header = polyStroke('header', linePoints(120, 130, 440, 130), 4);
    const top = polyStroke('top', linePoints(100, 180, 500, 180), 4);
    const right = polyStroke('right', linePoints(500, 180, 500, 400), 4);
    const bottom = polyStroke('bottom', linePoints(100, 370, 500, 400), 4);
    const left = polyStroke('left', linePoints(100, 180, 100, 370), 4);
    const poem = polyStroke('poem', linePoints(180, 250, 400, 300), 4);
    const inner = enclosingInterior(
      poem,
      ['poem'],
      sceneOf(header, top, right, bottom, left, poem),
    );
    expect(inner).not.toBeNull();
    expect(inner!.y).toBeGreaterThan(184);
    expect(inner!.y + inner!.height).toBeLessThan(370);
  });

  it('returns null for the middle line of an open paragraph', () => {
    const l1 = polyStroke('l1', linePoints(100, 100, 400, 100));
    const l2 = polyStroke('l2', linePoints(140, 140, 360, 140));
    const l3 = polyStroke('l3', linePoints(100, 180, 400, 180));
    expect(enclosingInterior(l2, ['l2'], sceneOf(l1, l2, l3))).toBeNull();
  });

  it('does not mistake a gap in the next line for the place of a word in a paragraph', () => {
    const words: Array<[string, number, number, number]> = [
      ['a1', 100, 420, 100],
      ['b1', 100, 160, 140],
      ['b2', 180, 250, 140],
      ['b3', 270, 420, 140],
      ['c1', 100, 170, 180],
      ['c2', 390, 420, 180],
      ['d1', 100, 420, 220],
    ];
    const strokes = words.map(([id, from, to, y]) =>
      polyStroke(
        id,
        Array.from({ length: 13 }, (_, i): [number, number] => [
          from + ((to - from) * i) / 12,
          y + (i % 2) * 20,
        ]),
      ),
    );
    const word = strokes.find(({ id }) => id === 'b2')!;
    const inner = enclosingInterior(word, ['b2'], sceneOf(...strokes));
    // The gap between c1 and c2 is larger, but it is not where the word was.
    if (inner) expect(inner.y).toBeLessThan(160);
  });

  it('detects a clean draw-and-hold circle with overlap seam as an enclosing frame', () => {
    const cx = 300;
    const cy = 260;
    const r = 110;
    const coords: Array<[number, number]> = Array.from({ length: 75 }, (_, i) => {
      const a = (2 * Math.PI * i) / 72;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    });
    const circle = polyStroke('clean-circle', coords, 2.5);
    const label = polyStroke('label', linePoints(270, 260, 330, 260), 2.5);
    const inner = enclosingInterior(label, ['label'], sceneOf(circle, label));
    expect(inner).not.toBeNull();
    expectStrictlyInside(inner!, circle);
  });
});
