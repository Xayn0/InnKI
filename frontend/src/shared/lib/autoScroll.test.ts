import { describe, expect, it } from 'vitest';
import { edgeScrollSpeed } from './autoScroll';

const list = { top: 100, bottom: 500 };

describe('edgeScrollSpeed', () => {
  it('rests in the middle of the list', () => {
    expect(edgeScrollSpeed(300, list)).toBe(0);
    expect(edgeScrollSpeed(140, list)).toBe(0);
  });

  it('scrolls toward the edge that is near, faster the closer it is', () => {
    expect(edgeScrollSpeed(125, list)).toBeLessThan(0);
    expect(edgeScrollSpeed(105, list)).toBeLessThan(edgeScrollSpeed(125, list));
    expect(edgeScrollSpeed(480, list)).toBeGreaterThan(0);
  });

  it('does not get faster beyond the edge', () => {
    expect(edgeScrollSpeed(900, list)).toBe(edgeScrollSpeed(500, list));
    expect(edgeScrollSpeed(-300, list)).toBe(edgeScrollSpeed(100, list));
  });
});
