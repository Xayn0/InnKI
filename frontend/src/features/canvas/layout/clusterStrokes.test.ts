import { describe, expect, it } from 'vitest';
import type { Rect, StrokeElement } from '../model/types';
import { strokeInRect } from '../testing/fixtures';
import { clusterStrokes } from './clusterStrokes';

function handwriting(prefix: string, text: string, x: number, y: number): StrokeElement[] {
  const strokes: StrokeElement[] = [];
  let left = x;
  [...text].forEach((symbol, index) => {
    if (symbol !== ' ') {
      strokes.push(strokeInRect(`${prefix}${index}`, { ...symbolBox(symbol), x: left, y }));
    }
    left += symbol === ' ' ? 14 : symbolBox(symbol).width + 7;
  });
  return strokes;
}

function symbolBox(symbol: string): Rect {
  if (symbol === '=' || symbol === '-') return { x: 0, y: 0, width: 20, height: 9 };
  if (symbol === '.') return { x: 0, y: 0, width: 3, height: 3 };
  return { x: 0, y: 0, width: 20, height: 30 };
}

function scaled(strokes: StrokeElement[], factor: number): StrokeElement[] {
  return strokes.map((stroke) => ({
    ...stroke,
    x: stroke.x * factor,
    y: stroke.y * factor,
    width: stroke.width * factor,
    height: stroke.height * factor,
  }));
}

const memberIds = (strokes: StrokeElement[]) =>
  clusterStrokes(strokes).map((cluster) => cluster.elementIds);

describe('clusterStrokes', () => {
  it('returns nothing for empty paper', () => {
    expect(clusterStrokes([])).toEqual([]);
  });

  it('keeps a formula together, including spaces around operators', () => {
    const formula = handwriting('f', 'S = {1. 2. 3. 4}', 100, 100);
    expect(memberIds(formula)).toEqual([formula.map((stroke) => stroke.id)]);
  });

  it('keeps a fraction and a sum with limits together', () => {
    const fraction = [
      ...handwriting('top', 'x + 1', 100, 100),
      strokeInRect('bar', { x: 95, y: 138, width: 130, height: 3 }),
      ...handwriting('bottom', '2 - y', 100, 149),
      strokeInRect('sigma', { x: 250, y: 115, width: 40, height: 50 }),
      strokeInRect('upper limit', { x: 262, y: 95, width: 12, height: 14 }),
      strokeInRect('lower limit', { x: 258, y: 171, width: 22, height: 14 }),
    ];
    expect(clusterStrokes(fraction)).toHaveLength(1);
  });

  it('keeps a hand-drawn graph together', () => {
    const node = (id: string, x: number, y: number) => [
      strokeInRect(id, { x, y, width: 44, height: 44 }),
      strokeInRect(`${id}-label`, { x: x + 15, y: y + 12, width: 12, height: 20 }),
    ];
    const graph = [
      ...node('a', 0, 0),
      ...node('b', 160, 20),
      ...node('c', 80, 140),
      strokeInRect('ab', { x: 48, y: 20, width: 106, height: 16 }),
      strokeInRect('bc', { x: 118, y: 68, width: 60, height: 76 }),
      strokeInRect('ca', { x: 26, y: 50, width: 58, height: 92 }),
    ];
    expect(clusterStrokes(graph)).toHaveLength(1);
  });

  it('separates columns and lines of unrelated work, in reading order', () => {
    const left = handwriting('left', 'x + 2 = 5', 0, 0);
    const right = handwriting('right', 'det A = 4', 420, 6);
    const next = handwriting('next', 'x = 3', 0, 58);
    const clusters = clusterStrokes([...next, ...right, ...left]);
    expect(clusters).toHaveLength(3);
    expect(clusters[0]?.elementIds).toEqual(left.map((stroke) => stroke.id));
    expect(clusters[1]?.elementIds).toEqual(right.map((stroke) => stroke.id));
    expect(clusters[2]?.elementIds).toEqual(next.map((stroke) => stroke.id));
  });

  it('gives the same groups for tiny and for huge writing', () => {
    const strokes = [
      ...handwriting('a', 'f(x) = 2x', 0, 0),
      ...handwriting('b', 'g(x) = x', 380, 0),
      ...handwriting('c', 'f o g', 0, 70),
    ];
    const groups = memberIds(strokes);
    expect(groups).toHaveLength(3);
    expect(memberIds(scaled(strokes, 0.2))).toEqual(groups);
    expect(memberIds(scaled(strokes, 6))).toEqual(groups);
  });

  it('judges small notes by their own size next to a large drawing', () => {
    const drawing = strokeInRect('drawing', { x: 0, y: 0, width: 600, height: 400 });
    const small = scaled(handwriting('small', 'a = 1 b = 2', 0, 0), 0.5);
    const note = small.map((stroke) => ({ ...stroke, x: stroke.x + 700 }));
    expect(clusterStrokes([drawing, ...note])).toHaveLength(2);
  });

  it('keeps a nearby equation separate from a multi-stroke tic-tac-toe grid', () => {
    const equation = scaled(handwriting('eq', 'x+1=2', 0, 0), 1.25).map((stroke) => ({
      ...stroke,
      x: stroke.x + 120,
      y: stroke.y + 200,
    }));
    const eqRight = Math.max(...equation.map((stroke) => stroke.x + stroke.width));
    const gridLeft = eqRight + 190;
    const grid = [
      strokeInRect('v1', { x: gridLeft + 80, y: 180, width: 3, height: 240 }),
      strokeInRect('v2', { x: gridLeft + 160, y: 180, width: 3, height: 240 }),
      strokeInRect('h1', { x: gridLeft, y: 260, width: 240, height: 3 }),
      strokeInRect('h2', { x: gridLeft, y: 340, width: 240, height: 3 }),
    ];
    const clusters = clusterStrokes([...equation, ...grid]);
    expect(clusters).toHaveLength(2);
    expect(clusters[0]?.elementIds).toEqual(equation.map((stroke) => stroke.id));
    expect(clusters[1]?.elementIds).toEqual(grid.map((stroke) => stroke.id));
  });

  it('reports the bounds of each group', () => {
    const strokes = [
      strokeInRect('a', { x: 10, y: 10, width: 20, height: 30 }),
      strokeInRect('b', { x: 35, y: 5, width: 20, height: 30 }),
    ];
    expect(clusterStrokes(strokes)[0]?.bounds).toEqual({ x: 10, y: 5, width: 45, height: 35 });
  });

  it('keeps a note line below wide cursive writing separate from the writing above', () => {
    const vectorLine = [
      strokeInRect('v-word1', { x: 100, y: 100, width: 150, height: 28 }),
      strokeInRect('v-word2', { x: 265, y: 100, width: 140, height: 30 }),
      strokeInRect('v-word3', { x: 420, y: 102, width: 130, height: 26 }),
      strokeInRect('v-eq', { x: 565, y: 112, width: 20, height: 8 }),
      strokeInRect('v-res', { x: 600, y: 100, width: 22, height: 30 }),
      strokeInRect('v-tail', { x: 635, y: 100, width: 20, height: 30 }),
      strokeInRect('v-dot', { x: 668, y: 124, width: 4, height: 4 }),
    ];
    const noteLine = [
      strokeInRect('n-1', { x: 100, y: 154, width: 120, height: 26 }),
      strokeInRect('n-2', { x: 235, y: 154, width: 130, height: 26 }),
      strokeInRect('n-3', { x: 380, y: 154, width: 110, height: 28 }),
    ];
    const clusters = clusterStrokes([...vectorLine, ...noteLine]);
    expect(clusters).toHaveLength(2);
    expect(clusters[0]?.elementIds).toEqual(vectorLine.map((s) => s.id));
    expect(clusters[1]?.elementIds).toEqual(noteLine.map((s) => s.id));
  });
});
