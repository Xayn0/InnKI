import { describe, expect, it } from 'vitest';
import { strokeInRect } from '../testing/fixtures';
import { markShapes } from './markShapes';

describe('markShapes', () => {
  it('preserves stroke opacity for PDF export and defaults to 1', () => {
    const base = strokeInRect('s1', { x: 10, y: 10, width: 80, height: 20 });
    expect(markShapes(base)[0]?.opacity).toBe(1);
    expect(markShapes({ ...base, opacity: 0.4 })[0]?.opacity).toBe(0.4);
    expect(markShapes({ ...base, opacity: 0 })[0]?.opacity).toBe(0);
  });
});
