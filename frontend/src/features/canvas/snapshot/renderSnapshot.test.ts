import { describe, expect, it } from 'vitest';
import { snapshotSize } from './renderSnapshot';

describe('snapshotSize', () => {
  it('caps the longest side and keeps the aspect ratio', () => {
    const wide = { x: 0, y: 0, width: 4000, height: 1000 };
    expect(snapshotSize(wide, 1568)).toEqual({ width: 1568, height: 392, scale: 0.392 });
    const tall = { x: 0, y: 0, width: 500, height: 3136 };
    expect(snapshotSize(tall, 1568)).toEqual({ width: 250, height: 1568, scale: 0.5 });
  });

  it('enlarges small selections for legibility, within limits', () => {
    const small = { x: 0, y: 0, width: 200, height: 60 };
    expect(snapshotSize(small, 1568)).toEqual({ width: 600, height: 180, scale: 3 });
  });

  it('never returns an empty image', () => {
    const flat = { x: 0, y: 0, width: 300, height: 0 };
    expect(snapshotSize(flat, 1568).height).toBe(1);
  });
});
