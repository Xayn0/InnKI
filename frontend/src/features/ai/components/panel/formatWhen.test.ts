import { describe, expect, it } from 'vitest';
import { formatWhen } from './formatWhen';

const NOW = new Date(2026, 0, 1, 15, 30);

describe('formatWhen', () => {
  it('gives the time of day for today', () => {
    expect(formatWhen(new Date(2026, 0, 1, 9, 5), NOW)).toMatch(/0?9.05/);
  });

  it('knows yesterday, also across the turn of the year', () => {
    expect(formatWhen(new Date(2025, 11, 31, 23, 59), NOW)).toBe('Yesterday');
  });

  it('gives the day, and the year only when it is another one', () => {
    expect(formatWhen(new Date(2025, 11, 3), NOW)).toBe('3 Dec 2025');
    expect(formatWhen(new Date(2025, 11, 3), new Date(2025, 11, 20))).toBe('3 Dec');
  });
});
