import { describe, expect, it } from 'vitest';
import { booked, HOUR, MINUTE, NOON } from '../testing/fixtures';
import {
  canModifySession,
  durationBarPercent,
  monthGrid,
  pastBooked,
  sessionPlacement,
  timelineBounds,
  upcomingBooked,
} from './schedule';

describe('timelineBounds', () => {
  it('uses 8 to 22 by default when no sessions fall outside', () => {
    const midday = new Date(2026, 11, 23, 10, 0);
    const bounds = timelineBounds([booked(midday, 0, { plannedMinutes: 60 })]);
    expect(bounds.startHour).toBe(8);
    expect(bounds.endHour).toBe(22);
    expect(bounds.hours).toEqual([8, 10, 12, 14, 16, 18, 20, 22]);
  });

  it('expands earlier for morning sessions and later for evening sessions', () => {
    const early = booked(new Date(2026, 11, 23, 6, 30), 0, { plannedMinutes: 60 });
    const late = booked(new Date(2026, 11, 23, 22, 30), 0, { plannedMinutes: 90 });
    const bounds = timelineBounds([early, late]);
    expect(bounds.startHour).toBe(6);
    expect(bounds.endHour).toBe(24);
  });
});

describe('sessionPlacement', () => {
  const bounds = { startHour: 8, endHour: 22, hours: [8, 10, 12, 14, 16, 18, 20, 22] };

  it('sizes bars proportionally to session duration', () => {
    const s30 = booked(new Date(2026, 11, 23, 10, 0), 0, { plannedMinutes: 30 });
    const s60 = booked(new Date(2026, 11, 23, 10, 0), 0, { plannedMinutes: 60 });
    const s180 = booked(new Date(2026, 11, 23, 10, 0), 0, { plannedMinutes: 180 });
    const p30 = sessionPlacement(s30, bounds);
    const p60 = sessionPlacement(s60, bounds);
    const p180 = sessionPlacement(s180, bounds);
    expect(p60.widthPct).toBeCloseTo(p30.widthPct * 2, 5);
    expect(p180.widthPct).toBeCloseTo(p60.widthPct * 3, 5);
    expect(p30.leftPct).toBeCloseTo((2 / 14) * 100, 5);
    expect(p30.labelSide).toBe('right');
    expect(p180.labelSide).toBe('right');
    const s240 = booked(new Date(2026, 11, 23, 10, 0), 0, { plannedMinutes: 240 });
    expect(sessionPlacement(s240, bounds).labelSide).toBe('inside');
  });

  it('places labels on the left near the end of the timeline and clamps past midnight', () => {
    const late = booked(new Date(2026, 11, 23, 21, 0), 0, { plannedMinutes: 120 });
    const placement = sessionPlacement(late, bounds);
    expect(placement.leftPct + placement.widthPct).toBeCloseTo(100, 5);
    expect(placement.labelSide).toBe('left');
  });
});

describe('durationBarPercent', () => {
  it('scales durations smoothly with floor and ceiling', () => {
    expect(durationBarPercent(25)).toBe(14);
    expect(durationBarPercent(60)).toBe(33);
    expect(durationBarPercent(180)).toBe(100);
    expect(durationBarPercent(300)).toBe(100);
  });
});

describe('monthGrid', () => {
  it('starts on Monday, ends on Sunday, and includes every day of the month', () => {
    const anchor = new Date(2026, 11, 1);
    const grid = monthGrid(anchor);
    expect(grid[0]?.getDay()).toBe(1);
    expect(grid.at(-1)?.getDay()).toBe(0);
    expect(grid.length % 7).toBe(0);
    const decemberDays = grid.filter((d) => d.getMonth() === 11);
    expect(decemberDays).toHaveLength(31);
  });
});

describe('upcomingBooked, pastBooked, and canModifySession', () => {
  it('partitions upcoming and past sessions and restricts modification appropriately', () => {
    const now = NOON.getTime();
    const soon = booked(now + HOUR, 0, { plannedMinutes: 60 });
    const later = booked(now + 4 * HOUR, 0, { plannedMinutes: 60 });
    const runningFresh = booked(now - 10 * MINUTE, 0, { plannedMinutes: 60 });
    const runningStudied = booked(now - 10 * MINUTE, 5, { plannedMinutes: 60 });
    const finished = booked(now - 3 * HOUR, 40, { plannedMinutes: 60 });
    const all = [later, finished, runningStudied, soon, runningFresh];

    expect(upcomingBooked(all, now).map((s) => s.id)).toEqual([
      runningStudied.id,
      runningFresh.id,
      soon.id,
      later.id,
    ]);
    expect(pastBooked(all, now).map((s) => s.id)).toEqual([finished.id]);
    expect(canModifySession(soon, now)).toBe(true);
    expect(canModifySession(runningFresh, now)).toBe(true);
    expect(canModifySession(runningStudied, now)).toBe(false);
    expect(canModifySession(finished, now)).toBe(false);
  });
});
