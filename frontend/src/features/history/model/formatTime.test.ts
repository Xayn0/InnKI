import { describe, expect, it } from 'vitest';
import { formatDaysLeft, formatPlainTime, formatTimeInSentence } from './formatTime';

const NOW = new Date(2026, 11, 24, 15, 30, 0).getTime();

describe('formatPlainTime', () => {
  it('uses plain relative phrases for recent times and day labels for older ones', () => {
    expect(formatPlainTime(new Date(NOW - 20_000).toISOString(), NOW)).toBe('Just now');
    expect(formatPlainTime(new Date(NOW - 60_000).toISOString(), NOW)).toBe('1 minute ago');
    expect(formatPlainTime(new Date(NOW - 12 * 60_000).toISOString(), NOW)).toBe('12 minutes ago');
    expect(formatPlainTime(new Date(2026, 11, 24, 9, 15).toISOString(), NOW)).toMatch(/^Today at /);
    expect(formatPlainTime(new Date(2026, 11, 23, 18, 5).toISOString(), NOW)).toMatch(
      /^Yesterday at /,
    );
    expect(formatPlainTime(new Date(2026, 11, 10, 11, 0).toISOString(), NOW)).not.toMatch(
      /^(Today|Yesterday|Just now)/,
    );
  });
});

describe('formatTimeInSentence', () => {
  it('begins in lower case, but leaves the names of months alone', () => {
    const [recent, old] = [new Date(NOW - 20_000), new Date(2026, 11, 10, 11, 0)];
    expect(formatTimeInSentence(recent.toISOString(), NOW)).toBe('just now');
    const plain = formatPlainTime(old.toISOString(), NOW);
    expect(formatTimeInSentence(old.toISOString(), NOW)).toBe(plain);
  });
});

describe('formatDaysLeft', () => {
  it('says how long something can still be restored', () => {
    expect(formatDaysLeft(new Date(NOW - 1000).toISOString(), NOW)).toBe('30 days left');
    expect(formatDaysLeft(new Date(NOW - 29.5 * 24 * 60 * 60 * 1000).toISOString(), NOW)).toBe(
      '1 day left',
    );
  });
});
