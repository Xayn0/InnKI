import { expect, it } from 'vitest';
import { DAY_MS, daysLeft, isExpired } from './retention';

const NOW = Date.parse('2026-12-24T14:00:00.000Z');
const daysAgo = (days: number) => new Date(NOW - days * DAY_MS).toISOString();

it('keeps things for 30 days', () => {
  expect(isExpired(daysAgo(30), NOW)).toBe(false);
  expect(isExpired(daysAgo(30.01), NOW)).toBe(true);
});

it('counts down to the last day', () => {
  const days = [0, 0.5, 1, 29, 29.5].map((past) => daysLeft(daysAgo(past), NOW));
  expect(days).toEqual([30, 30, 29, 1, 1]);
});
