import { describe, expect, it } from 'vitest';
import type { StudyBreak, StudySession } from '@/services/persistence';
import { booked, daysAgo, NOON, timed } from '../testing/fixtures';
import {
  buildStudyAnalyticsDigest,
  filterSessionsInRange,
  formatRangeLabel,
  summarizePreviousReports,
} from './reportData';
import type { StoredStudyReport } from './reportTypes';

function makeBreak(overrides: Partial<StudyBreak>): StudyBreak {
  return {
    id: overrides.id ?? 'brk-1',
    sessionId: overrides.sessionId ?? null,
    notebookId: overrides.notebookId ?? null,
    kind: overrides.kind ?? 'planned',
    startsAt: overrides.startsAt ?? daysAgo(1, 10).toISOString(),
    targetSeconds: overrides.targetSeconds ?? 300,
    durationSeconds: overrides.durationSeconds ?? 300,
  };
}

describe('buildStudyAnalyticsDigest', () => {
  it('handles zero sessions cleanly without NaN or Infinity', () => {
    const digest = buildStudyAnalyticsDigest({
      sessions: [],
      breaks: [],
      notebooks: [],
      fromDate: null,
      toDate: null,
      now: NOON,
    });

    expect(digest.dataQuality).toBe('empty');
    expect(digest.rangeCalendarDays).toBe(0);
    expect(digest.trendSeries).toEqual({ unit: 'day', points: [] });
    expect(digest.totals).toEqual({
      focusMinutes: 0,
      breakMinutes: 0,
      focusSharePct: null,
      activeDays: 0,
      currentStreak: 0,
      longestStreak: 0,
      sessionCount: 0,
      bookedCount: 0,
      keptCount: 0,
      missedCount: 0,
      partlyCount: 0,
      followThroughPct: null,
      avgSessionMinutes: 0,
      medianSessionMinutes: 0,
      plannedVsActualRatio: null,
    });
    expect(digest.subjects).toEqual([]);
    expect(digest.subjectTimeMatrix).toEqual([]);
    expect(digest.subjectPlanMatrix).toEqual([]);
    expect(digest.hours).toEqual([]);
    expect(digest.bestHour).toBeNull();
    expect(digest.worstHour).toBeNull();
    expect(digest.daysOfWeek).toHaveLength(7);
    expect(digest.weekdayVsWeekend.weekday.activeDays).toBe(0);
    expect(digest.weekdayVsWeekend.weekend.activeDays).toBe(0);
    expect(digest.plans).toEqual([]);
    expect(digest.breaks.targetedCount).toBe(0);
    expect(digest.breaks.overrunCount).toBe(0);
    expect(digest.breaks.maxOverrunMinutes).toBeNull();
    expect(digest.breaks.onTargetPct).toBeNull();
    expect(digest.breaks.breaksPerFocusHour).toBeNull();
  });

  it('produces sparse quality for a single session and withholds single-session best/worst hours', () => {
    const session = booked(daysAgo(0, 9), 25, {
      notebookId: 'math',
      plan: 'pomodoro',
      plannedMinutes: 30,
      goals: [{ text: 'Solve 3 proofs', isReached: true, note: 'Smooth start' }],
      reviewedAt: NOON.toISOString(),
    });

    const digest = buildStudyAnalyticsDigest({
      sessions: [session],
      breaks: [],
      notebooks: [{ id: 'math', name: 'Linear Algebra' }],
      fromDate: null,
      toDate: null,
      now: NOON,
    });

    expect(digest.dataQuality).toBe('sparse');
    expect(digest.rangeCalendarDays).toBe(1);
    expect(digest.totals.focusMinutes).toBe(25);
    expect(digest.totals.medianSessionMinutes).toBe(25);
    expect(digest.totals.activeDays).toBe(1);
    expect(digest.totals.currentStreak).toBe(1);
    expect(digest.totals.longestStreak).toBe(1);
    expect(digest.totals.followThroughPct).toBe(100);
    expect(digest.bestHour).toBeNull();
    expect(digest.worstHour).toBeNull();
    expect(digest.subjects[0]).toMatchObject({
      name: 'Linear Algebra',
      sessionCount: 1,
      booked: 1,
      kept: 1,
      partly: 0,
      missed: 0,
      followThroughPct: 100,
      completionSampleCount: 1,
      goalReachPct: 100,
      goalsAnswered: 1,
    });
    expect(digest.plans).toHaveLength(1);
    expect(digest.plans[0]).toMatchObject({
      plan: 'pomodoro',
      sessionCount: 1,
      bookedCount: 1,
      keptCount: 1,
      targetedBreakCount: 0,
    });
    expect(digest.reflections).toHaveLength(1);
    expect(digest.reflections[0]?.date).toBe('Dec 23');
    expect(digest.reflections[0]?.goals[0]?.note).toBe('Smooth start');
  });

  it('computes digest v2 fields, matrices, sample counts, breaks, streaks, and range filters across rich data', () => {
    const sessions: StudySession[] = [];
    const breaks: StudyBreak[] = [];

    for (let day = 0; day < 8; day += 1) {
      const morning = booked(daysAgo(day, 9), 55, {
        notebookId: 'math',
        title: 'Proofs',
        plan: 'on-and-off',
        plannedMinutes: 60,
        goals: [{ text: `Sheet ${day + 1}`, isReached: true, note: 'Focused early' }],
        reviewedAt: daysAgo(day, 10).toISOString(),
      });
      const night = booked(daysAgo(day, 22), day % 4 === 0 ? 45 : 0, {
        notebookId: 'bio',
        title: 'Cell biology',
        plan: 'deep-work',
        plannedMinutes: 60,
        goals: [{ text: `Chapter ${day + 1}`, isReached: false, note: 'Too tired late' }],
        reviewedAt: daysAgo(day, 23).toISOString(),
      });
      sessions.push(morning, night);
      breaks.push(
        makeBreak({
          id: `b-plan-${day}`,
          sessionId: morning.id,
          kind: 'planned',
          startsAt: daysAgo(day, 10).toISOString(),
          targetSeconds: 600,
          durationSeconds: 540,
        }),
      );
      if (day % 2 === 0) {
        breaks.push(
          makeBreak({
            id: `b-mid-${day}`,
            sessionId: night.id,
            kind: 'mid-session',
            startsAt: daysAgo(day, 22).toISOString(),
            targetSeconds: 300,
            durationSeconds: day === 2 ? 600 : 480,
          }),
        );
      }
    }
    sessions.push(timed(daysAgo(2, 15), 40, 'math'));
    sessions.push(booked(new Date(NOON.getTime() + 4 * 3600 * 1000), 0, { title: 'Future slot' }));

    const digest = buildStudyAnalyticsDigest({
      sessions,
      breaks,
      notebooks: [
        { id: 'math', name: 'Maths' },
        { id: 'bio', name: 'Biology' },
      ],
      fromDate: null,
      toDate: null,
      now: NOON,
    });

    expect(digest.dataQuality).toBe('rich');
    expect(digest.rangeCalendarDays).toBe(8);
    expect(digest.trendSeries.unit).toBe('day');
    expect(digest.trendSeries.points).toHaveLength(8);
    expect(digest.trendSeries.points.at(-1)?.label).toBe('Dec 23');
    expect(digest.totals.activeDays).toBe(8);
    expect(digest.totals.currentStreak).toBe(8);
    expect(digest.totals.longestStreak).toBe(8);
    expect(digest.totals.bookedCount).toBe(15);
    expect(digest.totals.keptCount).toBe(9);
    expect(digest.totals.missedCount).toBe(6);
    expect(digest.totals.medianSessionMinutes).toBe(55);

    const maths = digest.subjects.find((item) => item.name === 'Maths');
    const bio = digest.subjects.find((item) => item.name === 'Biology');
    expect(maths).toMatchObject({
      sessionCount: 9,
      booked: 8,
      kept: 8,
      partly: 0,
      missed: 0,
      followThroughPct: 100,
      completionSampleCount: 8,
      goalsAnswered: 8,
    });
    expect(bio).toMatchObject({
      sessionCount: 1,
      booked: 7,
      kept: 1,
      partly: 0,
      missed: 6,
      followThroughPct: 14,
      completionSampleCount: 7,
      goalsAnswered: 7,
    });
    expect(digest.subjectTimeMatrix).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ subject: 'Maths', part: 'morning', booked: 8, kept: 8 }),
        expect.objectContaining({ subject: 'Biology', part: 'night', booked: 7, kept: 1 }),
      ]),
    );
    expect(digest.subjectTimeMatrix.some((cell) => cell.part === 'afternoon')).toBe(false);
    expect(digest.subjectPlanMatrix).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ subject: 'Maths', plan: 'on-and-off', booked: 8 }),
        expect.objectContaining({ subject: 'Biology', plan: 'deep-work', booked: 7 }),
      ]),
    );
    expect(digest.weekdayVsWeekend.weekday.activeDays).toBe(6);
    expect(digest.weekdayVsWeekend.weekend.activeDays).toBe(2);
    expect(digest.bestHour?.hour).toBe(9);
    expect(digest.worstHour?.hour).toBe(22);

    const onAndOff = digest.plans.find((item) => item.plan === 'on-and-off');
    expect(onAndOff).toMatchObject({
      sessionCount: 8,
      bookedCount: 8,
      keptCount: 8,
      keptPct: 100,
      breakAdherencePct: 100,
      targetedBreakCount: 8,
    });
    expect(digest.plans.some((item) => item.plan === 'freestyle')).toBe(false);

    expect(digest.breaks).toMatchObject({
      plannedCount: 8,
      midSessionCount: 3,
      targetedCount: 11,
      overrunCount: 3,
      maxOverrunMinutes: 5,
    });
    expect(digest.breaks.breaksPerFocusHour).toBeGreaterThan(0);

    const serialized = JSON.stringify(digest);
    expect(serialized).not.toMatch(/\d{4}-\d{2}-\d{2}/);

    const narrow = filterSessionsInRange(
      sessions,
      { fromDate: '2026-12-22', toDate: '2026-12-23' },
      NOON,
    );
    expect(narrow.length).toBeGreaterThan(0);
    expect(narrow.length).toBeLessThan(sessions.length);
  });

  it('requires at least 2 bookings or sessions before naming bestHour or worstHour', () => {
    const digestSingleEach = buildStudyAnalyticsDigest({
      sessions: [
        booked(daysAgo(1, 9), 50, { plannedMinutes: 60 }),
        booked(daysAgo(2, 22), 0, { plannedMinutes: 60 }),
      ],
      breaks: [],
      notebooks: [{ id: 'math', name: 'Maths' }],
      fromDate: null,
      toDate: null,
      now: NOON,
    });
    expect(digestSingleEach.bestHour).toBeNull();
    expect(digestSingleEach.worstHour).toBeNull();

    const digestOneQualified = buildStudyAnalyticsDigest({
      sessions: [
        booked(daysAgo(1, 9), 50, { plannedMinutes: 60 }),
        booked(daysAgo(2, 9), 55, { plannedMinutes: 60 }),
        booked(daysAgo(2, 22), 0, { plannedMinutes: 60 }),
      ],
      breaks: [],
      notebooks: [{ id: 'math', name: 'Maths' }],
      fromDate: null,
      toDate: null,
      now: NOON,
    });
    expect(digestOneQualified.bestHour?.hour).toBe(9);
    expect(digestOneQualified.worstHour).toBeNull();

    const digestTimedOnly = buildStudyAnalyticsDigest({
      sessions: [
        timed(daysAgo(1, 10), 60),
        timed(daysAgo(2, 10), 50),
        timed(daysAgo(1, 16), 15),
        timed(daysAgo(2, 16), 20),
      ],
      breaks: [],
      notebooks: [{ id: 'math', name: 'Maths' }],
      fromDate: null,
      toDate: null,
      now: NOON,
    });
    expect(digestTimedOnly.bestHour?.hour).toBe(10);
    expect(digestTimedOnly.worstHour?.hour).toBe(16);
  });

  it('computes DST-safe streaks and checks full history for currentStreak across filtered ranges', () => {
    const dstNow = new Date(2026, 3, 2, 12);
    const dstSessions = [
      timed(new Date(2026, 2, 28, 10), 30),
      timed(new Date(2026, 2, 29, 10), 30),
      timed(new Date(2026, 2, 30, 10), 30),
      timed(new Date(2026, 2, 31, 10), 30),
      timed(new Date(2026, 3, 1, 10), 30),
      timed(new Date(2026, 3, 2, 10), 30),
    ];

    const full = buildStudyAnalyticsDigest({
      sessions: dstSessions,
      breaks: [],
      notebooks: [{ id: 'math', name: 'Maths' }],
      fromDate: null,
      toDate: null,
      now: dstNow,
    });
    expect(full.totals.activeDays).toBe(6);
    expect(full.totals.currentStreak).toBe(6);
    expect(full.totals.longestStreak).toBe(6);

    const last3 = buildStudyAnalyticsDigest({
      sessions: dstSessions,
      breaks: [],
      notebooks: [{ id: 'math', name: 'Maths' }],
      fromDate: '2026-03-31',
      toDate: '2026-04-02',
      now: dstNow,
    });
    expect(last3.rangeCalendarDays).toBe(3);
    expect(last3.totals.activeDays).toBe(3);
    expect(last3.totals.currentStreak).toBe(6);
    expect(last3.totals.longestStreak).toBe(6);
  });

  it('filters out empty reflections and zero-count plans cleanly', () => {
    const digest = buildStudyAnalyticsDigest({
      sessions: [
        booked(daysAgo(1, 9), 40, {
          plan: 'pomodoro',
          goals: [],
          reviewedAt: daysAgo(1, 10).toISOString(),
        }),
        booked(daysAgo(2, 9), 40, {
          plan: 'pomodoro',
          goals: [{ text: '   ', isReached: null, note: '   ' }],
          reviewedAt: daysAgo(2, 10).toISOString(),
        }),
        booked(daysAgo(3, 9), 40, {
          plan: 'pomodoro',
          goals: [{ text: 'Review theorems', isReached: true, note: '' }],
          reviewedAt: daysAgo(3, 10).toISOString(),
        }),
      ],
      breaks: [],
      notebooks: [{ id: 'math', name: 'Maths' }],
      fromDate: null,
      toDate: null,
      now: NOON,
    });

    expect(digest.reflections).toHaveLength(1);
    expect(digest.reflections[0]?.goals[0]?.text).toBe('Review theorems');
    expect(digest.plans.map((item) => item.plan)).toEqual(['pomodoro']);
  });

  it('formats range labels and caps summarized previous reports with human-readable dates', () => {
    expect(formatRangeLabel({ fromDate: null, toDate: null })).toBe('All sessions');
    expect(formatRangeLabel({ fromDate: '2026-12-01', toDate: '2026-12-23' })).toBe(
      'Dec 1 to Dec 23, 2026',
    );
    expect(formatRangeLabel({ fromDate: '2025-12-01', toDate: '2026-01-05' })).toBe(
      'Dec 1, 2025 to Jan 5, 2026',
    );
    expect(formatRangeLabel({ fromDate: '2026-12-23', toDate: '2026-12-23' })).toBe('Dec 23, 2026');
    expect(formatRangeLabel({ fromDate: '2026-12-01', toDate: null })).toBe('From Dec 1, 2026');
    expect(formatRangeLabel({ fromDate: null, toDate: '2026-12-23' })).toBe('Up to Dec 23, 2026');

    const baseDigest = buildStudyAnalyticsDigest({
      sessions: [],
      breaks: [],
      notebooks: [],
      fromDate: null,
      toDate: null,
      now: NOON,
    });

    const reports: StoredStudyReport[] = Array.from({ length: 7 }, (_, index) => ({
      id: `rep-${index + 1}`,
      accountId: null,
      createdAt: new Date(2026, 11, 17 + index, 12).toISOString(),
      rangeLabel: 'All sessions',
      fromDate: '2026-12-01',
      toDate: '2026-12-23',
      requestedModel: 'auto',
      resolvedModel: { id: 'auto', label: 'Auto', isFree: true },
      analytics: {
        ...baseDigest,
        totals: { ...baseDigest.totals, focusMinutes: 180 + index, followThroughPct: 75 },
      },
      report: {
        title: `Report ${index + 1}`,
        dataSufficiency: 'limited',
        dataNotice: 'Only 5 active days so far.',
        profileOverview: 'x'.repeat(550),
        comparisonToPrevious: null,
        highlights: [
          ...Array.from({ length: 7 }, (_, n) => ({
            category: 'strength' as const,
            title: `Strength ${n + 1}`,
            evidence: 'evidence',
            detail: 'detail',
            action: 'action',
          })),
          ...Array.from({ length: 7 }, (_, n) => ({
            category: 'warning' as const,
            title: `Warning ${n + 1}`,
            evidence: 'evidence',
            detail: 'detail',
            action: 'action',
          })),
        ],
        charts: [],
        closingQuote: {
          leadIn: 'But remember...',
          quote: 'Well begun is half done.',
          author: 'Aristotle',
        },
      },
      chat: [],
    }));

    const summaries = summarizePreviousReports(reports);
    expect(summaries).toHaveLength(5);
    expect(summaries[0]).toEqual({
      createdAt: 'Dec 23, 2026',
      rangeLabel: 'All sessions',
      title: 'Report 7',
      profileOverview: 'x'.repeat(400),
      strengths: ['Strength 1', 'Strength 2', 'Strength 3', 'Strength 4', 'Strength 5'],
      warnings: ['Warning 1', 'Warning 2', 'Warning 3', 'Warning 4', 'Warning 5'],
      focusMinutes: 186,
      followThroughPct: 75,
    });
    expect('id' in summaries[0]!).toBe(false);
    expect('fromDate' in summaries[0]!).toBe(false);
    expect('toDate' in summaries[0]!).toBe(false);
    expect(JSON.stringify(summaries)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it('groups untethered sessions by trimmed title case-insensitively and falls back when blank', () => {
    const digest = buildStudyAnalyticsDigest({
      sessions: [
        booked(daysAgo(1, 9), 40, {
          notebookId: null,
          title: 'Linear Algebra',
          plannedMinutes: 40,
        }),
        booked(daysAgo(2, 10), 20, {
          notebookId: null,
          title: '  linear algebra ',
          plannedMinutes: 30,
        }),
        booked(daysAgo(1, 15), 0, { notebookId: null, title: 'DSA', plannedMinutes: 45 }),
        booked(daysAgo(2, 16), 15, { notebookId: null, title: '   ', plannedMinutes: 15 }),
      ],
      breaks: [],
      notebooks: [],
      fromDate: null,
      toDate: null,
      now: NOON,
    });

    expect(
      digest.subjects.map((subject) => [subject.name, subject.focusMinutes, subject.booked]),
    ).toEqual([
      ['Linear Algebra', 60, 2],
      ['No notebook', 15, 1],
      ['DSA', 0, 1],
    ]);
  });

  it('keeps distinct same-name notebooks separate in subject matrices and marks truncated trends', () => {
    const digest = buildStudyAnalyticsDigest({
      sessions: [
        booked(daysAgo(1, 9), 40, { notebookId: 'nb-a', plannedMinutes: 40 }),
        booked(daysAgo(2, 9), 40, { notebookId: 'nb-b', plannedMinutes: 40 }),
        booked(daysAgo(120 * 7, 10), 40, { notebookId: 'nb-c', plannedMinutes: 40 }),
      ],
      breaks: [],
      notebooks: [
        { id: 'nb-a', name: 'Math' },
        { id: 'nb-b', name: 'Math' },
        { id: 'nb-c', name: 'Physics' },
      ],
      fromDate: null,
      toDate: null,
      now: NOON,
    });

    expect(digest.subjects.filter((s) => s.name === 'Math')).toHaveLength(2);
    expect(digest.subjectTimeMatrix).toEqual([]);
    expect(digest.subjectPlanMatrix).toEqual([]);
    expect(digest.trendSeries.truncated).toBe(true);
    expect(digest.trendSeries.points).toHaveLength(104);
  });
});
