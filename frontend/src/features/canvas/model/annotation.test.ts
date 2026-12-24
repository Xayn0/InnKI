import { describe, expect, it } from 'vitest';
import {
  annotationLines,
  annotationLineWidth,
  markBounds,
  noteBounds,
  noteSize,
} from './annotation';
import { rectContainsPoint, rectContainsRect } from './geometry';
import type { AnnotationElement, AnnotationStyle, Point } from './types';

const TARGET = { x: 100, y: 200, width: 300, height: 30 };

function mark(style: AnnotationStyle, noteOffset?: Point): AnnotationElement {
  return {
    ...TARGET,
    id: 'mark',
    type: 'annotation',
    author: 'ai',
    createdAt: 0,
    style,
    color: 'ink.ai',
    note: noteOffset && 'Sign error',
    noteOffset,
  };
}

describe('markBounds', () => {
  const styles: AnnotationStyle[] = ['circle', 'underline', 'arrow', 'highlight', 'check', 'cross'];

  it.each(styles)('contains the target and every line of a %s', (style) => {
    const annotation = mark(style, { x: 420, y: -80 });
    const bounds = markBounds(annotation);
    expect(rectContainsRect(bounds, TARGET)).toBe(true);
    for (const { x, y } of annotationLines(annotation).flat()) {
      expect(rectContainsPoint(bounds, { x: x + TARGET.x, y: y + TARGET.y })).toBe(true);
    }
  });

  it('leaves the lines above and below a circled one alone', () => {
    const { y, height } = markBounds(mark('circle'));
    expect(y).toBeGreaterThan(TARGET.y - 20);
    expect(y + height).toBeLessThan(TARGET.y + TARGET.height + 20);
  });
});

describe('notes', () => {
  it('get a line to their circle only when they are far away from it', () => {
    expect(annotationLines(mark('circle', { x: 350, y: 5 }))).toHaveLength(1);
    expect(annotationLines(mark('circle', { x: 350, y: 200 }))).toHaveLength(2);
  });

  it('take up space at their offset', () => {
    expect(noteBounds(mark('circle'))).toBeNull();
    expect(noteBounds(mark('circle', { x: 350, y: 5 }))).toMatchObject({ x: 450, y: 205 });
  });

  it('are sized by what math shows, not by its source', () => {
    const { width, height } = noteSize('$\\frac{d}{dx} x^{2} = 2 \\cdot x$');
    expect(height).toBe(20);
    expect(width).toBeLessThan(140);
  });
});

describe('a scale', () => {
  const styles: AnnotationStyle[] = ['circle', 'underline', 'arrow', 'highlight', 'check', 'cross'];

  it.each(styles)('makes a %s look the same next to writing that is larger', (style) => {
    const usual = { ...mark(style, { x: 420, y: -80 }), x: 0, y: 0 };
    const large = {
      ...usual,
      width: 6 * usual.width,
      height: 6 * usual.height,
      noteOffset: { x: 6 * 420, y: 6 * -80 },
      scale: 6,
    };
    const enlarged = annotationLines(usual).map((line) =>
      line.map(({ x, y }) => ({ x: expect.closeTo(6 * x), y: expect.closeTo(6 * y) })),
    );
    expect(annotationLines(large)).toEqual(enlarged);
    expect(noteBounds(large)?.width).toBeCloseTo(6 * noteBounds(usual)!.width);
    expect(noteBounds(large)?.x).toBeCloseTo(6 * noteBounds(usual)!.x);
    expect(annotationLineWidth(large)).toBeGreaterThan(annotationLineWidth(usual));
  });

  it('moves a note without an offset of its own as well', () => {
    const large = { ...mark('circle'), note: 'Sign error', scale: 4 };
    expect(noteBounds(large)!.x).toBe(TARGET.x + TARGET.width + 4 * 24);
  });
});
