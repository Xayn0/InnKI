import { describe, expect, it } from 'vitest';
import { Hand } from './Hand';

function sequence(seed: string): number[] {
  const hand = new Hand(seed);
  return Array.from({ length: 200 }, () => hand.vary(3));
}

describe('Hand', () => {
  it('repeats itself for the same seed, so that a preview does not change', () => {
    expect(sequence('S = {a, b}')).toEqual(sequence('S = {a, b}'));
    expect(sequence('S = {a, b}')).not.toEqual(sequence('S = {a, c}'));
  });

  it('varies in both directions, but never by more than asked', () => {
    const values = sequence('x');
    expect(Math.max(...values)).toBeGreaterThan(1);
    expect(Math.min(...values)).toBeLessThan(-1);
    expect(values.every((value) => Math.abs(value) <= 3)).toBe(true);
  });

  it('picks nothing from nothing', () => {
    expect(new Hand('x').pick([])).toBeUndefined();
    expect(new Hand('x').pick(['only'])).toBe('only');
  });
});
