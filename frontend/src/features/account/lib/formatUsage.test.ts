import { expect, it } from 'vitest';
import { formatRenewal, formatSize } from './formatUsage';

it.each([
  [0, '0 MB'],
  [2000, 'less than 0.1 MB'],
  [2.5 * 1024 * 1024, '2.5 MB'],
  [1000 * 1024 * 1024, '1,000 MB'],
])('writes %i bytes as %s', (bytes, expected) => {
  expect(formatSize(bytes)).toBe(expected);
});

it('names the day in UTC, where the month is counted', () => {
  expect(formatRenewal('2027-01-01T00:00:00+00:00')).toBe('1 January');
});
