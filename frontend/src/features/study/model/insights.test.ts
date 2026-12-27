import { describe, expect, it } from 'vitest';
import type { StudyBreak } from '@/services/persistence';
import { booked, daysAgo, NOON, timed } from '../testing/fixtures';
import {
  activitySeries,
  breakStats,
  dailyActivity,
  findPattern,
  followThrough,
  niceChartCeilingSeconds,
  summaryMetrics,
  timeByNotebook,
  weekHours,
} from './insights';

describe('weekHours', () => {
  it('compares with the week before up to the same moment', () => {
    const sessions = [
      booked(daysAgo(2, 9), 60),
      timed(daysAgo(0, 8), 30),
      booked(daysAgo(8, 9), 45),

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
      { notebookId: 'deleted', name: 'Deleted notebook', seconds: 90 * 60 },
      { notebookId: 'math', name: 'Maths', seconds: 50 * 60 },
      { notebookId: null, name: 'No notebook', seconds: 10 * 60 },
    ]);
  });

  it('uses calendar-day cutoffs matching summaryMetrics across followThrough and timeByNotebook', () => {
    const startOfWindow = new Date(NOON.getFullYear(), NOON.getMonth(), NOON.getDate() - 6, 1, 0);
    const beforeWindow = new Date(NOON.getFullYear(), NOON.getMonth(), NOON.getDate() - 7, 23, 59);
    const sessions = [booked(startOfWindow, 45), booked(beforeWindow, 60)];
    const records = followThrough(sessions, NOON, 7);
    const totalShown = records.reduce((sum, record) => sum + record.sessions.length, 0);
    expect(totalShown).toBe(1);
    expect(timeByNotebook(sessions, [{ id: 'math', name: 'Maths' }], NOON, 7)).toEqual([
      { notebookId: 'math', name: 'Maths', seconds: 45 * 60 },
    ]);
    expect(summaryMetrics(sessions, [], '7d', NOON).focusSeconds).toBe(45 * 60);
  });
});

describe('break analytics and summary metrics', () => {
  const sampleBreaks: StudyBreak[] = [
    {
      id: 'b1',
      sessionId: 's1',
      notebookId: 'math',
      kind: 'planned',
      startsAt: daysAgo(1, 10).toISOString(),
      targetSeconds: 300,
      durationSeconds: 280,
    },
    {
      id: 'b2',
      sessionId: 's1',
      notebookId: 'math',
      kind: 'mid-session',
      startsAt: daysAgo(0, 9).toISOString(),
      targetSeconds: 300,
      durationSeconds: 420,
    },
    {
      id: 'b3',
      sessionId: null,
      notebookId: null,
      kind: 'standalone',
      startsAt: daysAgo(15, 11).toISOString(),
      targetSeconds: 600,
      durationSeconds: 600,
    },
  ];

  it('computes break counts, on-target rate, and respects range', () => {
    const week = breakStats(sampleBreaks, '7d', NOON);
    expect(week).toMatchObject({
      totalSeconds: 700,
      count: 2,
      plannedCount: 1,
      midSessionCount: 1,
      standaloneCount: 0,
      onTargetCount: 1,
      targetTotalCount: 2,
    });
    expect(breakStats(sampleBreaks, 'all', NOON).count).toBe(3);
  });

  it('computes summary metrics, focus ratio, streak, and daily chart points', () => {
    const sessions = [booked(daysAgo(0, 8), 50), booked(daysAgo(1, 8), 40)];
    const metrics = summaryMetrics(sessions, sampleBreaks, '7d', NOON);
    expect(metrics.focusSeconds).toBe(90 * 60);
    expect(metrics.breakSeconds).toBe(700);
    expect(metrics.currentStreakDays).toBe(2);
    expect(metrics.bestStreakDays).toBe(2);
    expect(metrics.focusShare).toBeCloseTo(5400 / 6100, 4);

    const chart = dailyActivity(sessions, sampleBreaks, 7, NOON);
    expect(chart).toHaveLength(7);
    expect(chart.at(-1)).toMatchObject({ focusSeconds: 50 * 60, breakSeconds: 420, breakCount: 1 });
    expect(chart.at(-2)).toMatchObject({ focusSeconds: 40 * 60, breakSeconds: 280, breakCount: 1 });
  });
});

describe('activitySeries', () => {
  const DEC_27 = new Date(2026, 11, 27, 15, 0);

  const makeBreak = (id: string, startsAt: Date, durationSeconds: number): StudyBreak => ({
    id,
    sessionId: null,
    notebookId: 'math',
    kind: 'standalone',
    startsAt: startsAt.toISOString(),
    targetSeconds: 300,
    durationSeconds,
  });

  it('builds 7 daily bars with weekday labels, month-change sublabels, and booked tracking', () => {
    const jan3 = new Date(2027, 0, 3, 15, 0);
    const sessions = [
      booked(new Date(2027, 0, 3, 9, 0), 60),
      booked(new Date(2027, 0, 3, 11, 0), 0),
      booked(new Date(2027, 0, 3, 18, 0), 0),
      timed(new Date(2027, 0, 3, 13, 0), 30),
      timed(new Date(2027, 0, 1, 10, 0), 45),
    ];
    const breaks = [
      makeBreak('b-1', new Date(2027, 0, 3, 10, 15), 600),
      makeBreak('b-2', new Date(2027, 0, 3, 13, 45), 900),
    ];

    const series = activitySeries(sessions, breaks, '7d', jan3);
    expect(series.unit).toBe('day');
    expect(series.points).toHaveLength(7);
    expect(series.points.map((p) => p.axisLabel)).toEqual([
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Sun',
    ]);
    expect(series.points.map((p) => p.axisSubLabel)).toEqual([
      '28',
      '29',
      '30',
      '31',
      'Jan 1',
      '2',
      '3',
    ]);
    expect(series.points.every((p) => p.showTick)).toBe(true);

    const today = series.points.at(-1);
    expect(today).toMatchObject({
      fullTitle: 'Today, Jan 3rd',
      focusSeconds: 90 * 60,
      breakSeconds: 1500,
      sessionCount: 2,
      breakCount: 2,
      bookedCount: 2,
      keptCount: 1,
      isCurrent: true,
    });
    expect(series.points[4]?.fullTitle).toBe('Friday, Jan 1st');
    expect(series.totalFocusSeconds).toBe(135 * 60);
    expect(series.totalBreakSeconds).toBe(1500);
    expect(series.avgFocusSeconds).toBeCloseTo((135 * 60) / 7, 2);
    expect(series.peakPoint?.key).toBe(today?.key);
  });

  it('builds 30 daily bars with non-repeating readable date ticks', () => {
    const series = activitySeries([], [], '30d', DEC_27);
    expect(series.unit).toBe('day');
    expect(series.points).toHaveLength(30);
    const visibleTicks = series.points.filter((p) => p.showTick).map((p) => p.axisLabel);
    expect(visibleTicks).toEqual([
      'Nov 28',
      'Dec 3',
      'Dec 8',
      'Dec 13',
      'Dec 18',
      'Dec 23',
      'Dec 27',
    ]);
    expect(series.points.every((p) => p.axisLabel !== 'Dec')).toBe(true);
    expect(series.peakPoint).toBeNull();
  });

  it('uses daily bars for empty or recent all-time activity (14 to 30 days)', () => {
    const empty = activitySeries([], [], 'all', DEC_27);
    expect(empty.unit).toBe('day');
    expect(empty.points).toHaveLength(14);
    expect(empty.peakPoint).toBeNull();

    const shortHistory = activitySeries(
      [timed(new Date(2026, 11, 22, 10, 0), 40)],
      [],
      'all',
      DEC_27,
    );
    expect(shortHistory.unit).toBe('day');
    expect(shortHistory.points).toHaveLength(14);

    const mediumHistory = activitySeries(
      [timed(new Date(2026, 11, 7, 10, 0), 40)],
      [],
      'all',
      DEC_27,
    );
    expect(mediumHistory.unit).toBe('day');
    expect(mediumHistory.points).toHaveLength(21);
  });

  it('aggregates into Monday-to-Sunday weekly buckets up to 16 weeks when span exceeds 30 days', () => {
    const sessions = [
      timed(new Date(2026, 9, 21, 9, 0), 50),
      timed(new Date(2026, 11, 15, 9, 0), 40),
      timed(new Date(2026, 11, 18, 10, 0), 35),
      timed(new Date(2026, 11, 27, 10, 0), 60),
    ];
    const series = activitySeries(sessions, [], 'all', DEC_27);
    expect(series.unit).toBe('week');
    expect(series.points).toHaveLength(10);
    expect(series.points[0]?.axisLabel).toBe('Oct 19');
    expect(series.points.at(-2)).toMatchObject({
      fullTitle: 'Week of Dec 14 to Dec 20',
      axisLabel: 'Dec 14',
      focusSeconds: 75 * 60,
      sessionCount: 2,
    });
    expect(series.points.at(-1)).toMatchObject({
      fullTitle: 'Week of Dec 21 to Dec 27',
      axisLabel: 'Dec 21',
      focusSeconds: 60 * 60,
      isCurrent: true,
    });

    const ancient = activitySeries(
      [timed(new Date(2025, 0, 5, 9, 0), 30), timed(new Date(2026, 11, 27, 10, 0), 45)],
      [],
      'all',
      DEC_27,
    );
    expect(ancient.unit).toBe('week');
    expect(ancient.points).toHaveLength(16);
  });

  it('picks clean y-axis ceilings', () => {
    expect(niceChartCeilingSeconds(0)).toBe(3600);
    expect(niceChartCeilingSeconds(45 * 60)).toBe(3600);
    expect(niceChartCeilingSeconds(75 * 60)).toBe(90 * 60);
    expect(niceChartCeilingSeconds(130 * 60)).toBe(180 * 60);
  });
});
