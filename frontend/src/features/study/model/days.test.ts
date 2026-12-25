import { describe, expect, it } from 'vitest';
import { NOON } from '../testing/fixtures';
import {
  addDays,
  dayKey,
  formatClock,
  formatDay,
  formatMinutes,
  fromInputs,
  startOfWeek,
  toInputTime,
  weekDays,
} from './days';

describe('days', () => {
  it('begin the week on Monday', () => {
    expect(dayKey(startOfWeek(NOON))).toBe('2026-12-21');
    expect(dayKey(startOfWeek(new Date(2026, 11, 27, 23)))).toBe('2026-12-21');
    expect(weekDays(startOfWeek(NOON)).map((day) => day.getDate())).toEqual([
      21, 22, 23, 24, 25, 26, 27,
    ]);
  });

  it('go across the end of a year', () => {
    expect(dayKey(addDays(NOON, 9))).toBe('2027-01-01');
  });

  it('have names when they are near', () => {
    expect(formatDay(NOON, NOON)).toBe('Today');
    expect(formatDay(addDays(NOON, 1), NOON)).toBe('Tomorrow');
    expect(formatDay(addDays(NOON, -1), NOON)).toBe('Yesterday');
    expect(formatDay(addDays(NOON, 2), NOON)).toBe('Friday, Dec 25');
  });
});

it('writes lengths and clocks', () => {
  expect([5, 60, 90, 59.6].map(formatMinutes)).toEqual(['5 min', '1 h', '1 h 30 min', '1 h']);
  expect([0, 65, 1500, 5400].map(formatClock)).toEqual(['0:00', '1:05', '25:00', '1:30:00']);
});

it('reads the fields of a form in local time', () => {
  const date = fromInputs('2026-12-23', '09:05');
  expect(date).toEqual(new Date(2026, 11, 23, 9, 5));
  expect(date && toInputTime(date)).toBe('09:05');
  expect(fromInputs('', '09:05')).toBeNull();
});
