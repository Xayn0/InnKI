import { describe, expect, it } from 'vitest';
import type { StrokeElement } from '@/features/canvas/model/types';
import { layoutSections } from './layoutSections';

function stroke(id: string, y: number, height: number): StrokeElement {
  return {
    id,
    type: 'stroke',
    tool: 'pen',
    color: 'ink.default',
    size: 2.5,
    simulatePressure: false,
    author: 'user',
    createdAt: 0,
    x: 0,
    y,
    width: 40,
    height,
    points: [0, 0, 0.5, 40, height, 0.5],
  };
}

describe('layoutSections', () => {
  it('stacks typed blocks vertically with a gap and marks them as AI content', () => {
    const scene = layoutSections([
      {
        kind: 'block',
        data: { kind: 'markdown', title: 'Rules', markdown: '$x^n$' },
        size: { width: 300, height: 120 },
      },
      {
        kind: 'block',
        data: { kind: 'markdown', markdown: 'One example' },
        size: { width: 280, height: 80 },
      },
    ]);

    const [first, second] = scene.order.map((id) => scene.elements[id]);
    expect(first).toMatchObject({
      type: 'block',
      author: 'ai',
      x: 48,
      y: 48,
      width: 300,
      height: 120,
      data: { kind: 'markdown', title: 'Rules', markdown: '$x^n$' },
    });
    expect(second).toMatchObject({
      type: 'block',
      author: 'ai',
      x: 48,
      y: 216,
      width: 280,
      height: 80,
      data: { kind: 'markdown', markdown: 'One example' },
    });
  });

  it('stacks handwritten stroke sections with distinct groupIds and preserves paint order', () => {
    const scene = layoutSections([
      {
        kind: 'strokes',
        strokes: [stroke('s1', 0, 20), stroke('s2', 25, 25)],
        size: { width: 200, height: 50 },
      },
      {
        kind: 'strokes',
        strokes: [stroke('s3', 4, 30)],
        size: { width: 150, height: 40 },
      },
    ]);

    expect(scene.order).toEqual(['s1', 's2', 's3']);
    const s1 = scene.elements.s1;
    const s2 = scene.elements.s2;
    const s3 = scene.elements.s3;
    if (s1?.type !== 'stroke' || s2?.type !== 'stroke' || s3?.type !== 'stroke') {
      throw new Error('Expected stroke elements.');
    }
    expect(s1).toMatchObject({ x: 48, y: 48, author: 'ai' });
    expect(s2).toMatchObject({ y: 73, author: 'ai' });
    expect(s3).toMatchObject({ y: 150, author: 'ai' });
    expect(s1.groupId).toBeTruthy();
    expect(s1.groupId).toBe(s2.groupId);
    expect(s3.groupId).toBeTruthy();
    expect(s3.groupId).not.toBe(s1.groupId);
  });
});
