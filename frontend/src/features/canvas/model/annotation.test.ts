import { describe, expect, it } from 'vitest';
import { annotationLines, markBounds, noteBounds, noteSize } from './annotation';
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
