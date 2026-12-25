import { describe, expect, it } from 'vitest';
import { booked, daysAgo, NOON, timed } from '../testing/fixtures';
import { findPattern, followThrough, timeByNotebook, weekHours } from './insights';

describe('weekHours', () => {
  it('compares with the week before up to the same moment', () => {
    // It is Wednesday noon.
    const sessions = [
      booked(daysAgo(2, 9), 60),
      timed(daysAgo(0, 8), 30),
      booked(daysAgo(8, 9), 45),
      // Last Thursday comes later in the week.
      booked(daysAgo(6, 9), 60),
    ];
    expect(weekHours(sessions, NOON)).toEqual({ thisWeek: 90 * 60, lastWeekByNow: 45 * 60 });
  });
});

describe('the time of the day', () => {
  const mornings = [1, 2, 3, 4, 5].map((day) => booked(daysAgo(day, 9), day === 5 ? 0 : 60));
  const evenings = [1, 2, 3, 4].map((day) => booked(daysAgo(day, 19), day === 1 ? 60 : 0));

  it('counts what was kept, without what is ahead, unbooked or long ago', () => {
    const others = [
      booked(NOON.getTime() + 1e6),
      timed(daysAgo(1, 9), 60),
      booked(daysAgo(40, 9), 60),
      booked(daysAgo(2, 23), 60),
      booked(daysAgo(2, 3), 0),
    ];
    const records = followThrough([...mornings, ...evenings, ...others], NOON);
    expect(records.map(({ part, kept, sessions }) => [part, kept, sessions.length])).toEqual([
      ['morning', 4, 5],
      ['afternoon', 0, 0],
      ['evening', 1, 4],
      ['night', 1, 2],
    ]);
  });

  it('names a pattern when the difference is clear', () => {
    const pattern = findPattern(followThrough([...mornings, ...evenings], NOON));
    expect(pattern).toMatchObject({ best: { part: 'morning' }, worst: { part: 'evening' } });
  });

  it('says nothing about a handful of sessions, or when they are alike', () => {
    expect(findPattern(followThrough([...mornings, ...evenings.slice(1)], NOON))).toBeNull();
    const kept = evenings.map((session) => ({ ...session, studiedSeconds: 3600 }));
    expect(findPattern(followThrough([...mornings, ...kept], NOON))).toBeNull();
    expect(findPattern(followThrough(mornings, NOON))).toBeNull();
  });
});

describe('timeByNotebook', () => {
  it('adds up the time of each notebook, most first, and keeps those that are gone', () => {
    const sessions = [
      booked(daysAgo(1, 9), 30),
      timed(daysAgo(2, 9), 20),
      booked(daysAgo(3, 9), 90, { notebookId: 'deleted', title: 'Physics' }),
      booked(daysAgo(3, 12), 0, { notebookId: 'unused' }),
      { ...timed(daysAgo(1, 20), 10), notebookId: null },
      booked(daysAgo(50, 9), 60),
    ];
    expect(timeByNotebook(sessions, [{ id: 'math', name: 'Maths' }], NOON)).toEqual([
      { notebookId: 'deleted', name: 'Physics', seconds: 90 * 60 },
      { notebookId: 'math', name: 'Maths', seconds: 50 * 60 },
      { notebookId: null, name: 'No notebook', seconds: 10 * 60 },
    ]);
  });
});
