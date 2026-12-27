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
      plannedVsActualRatio: null,
    });
    expect(digest.subjects).toEqual([]);
    expect(digest.hours).toEqual([]);
    expect(digest.bestHour).toBeNull();
    expect(digest.worstHour).toBeNull();
    expect(digest.daysOfWeek).toHaveLength(7);
    expect(digest.plans).toHaveLength(4);
    expect(digest.breaks.onTargetPct).toBeNull();
    expect(digest.breaks.breaksPerFocusHour).toBeNull();
  });

  it('produces sparse quality for a single session', () => {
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
    expect(digest.totals.focusMinutes).toBe(25);
    expect(digest.totals.activeDays).toBe(1);
    expect(digest.totals.currentStreak).toBe(1);
    expect(digest.totals.longestStreak).toBe(1);
    expect(digest.totals.followThroughPct).toBe(100);
    expect(digest.subjects[0]).toMatchObject({
      name: 'Linear Algebra',
      booked: 1,
      kept: 1,
      missed: 0,
      followThroughPct: 100,
      goalReachPct: 100,
    });
    expect(digest.reflections).toHaveLength(1);
    expect(digest.reflections[0]?.goals[0]?.note).toBe('Smooth start');
  });

  it('computes subjects, hours, plans, breaks, streaks, and range filters across rich data', () => {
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
            durationSeconds: 480,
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
    expect(digest.totals.activeDays).toBe(8);
    expect(digest.totals.currentStreak).toBe(8);
    expect(digest.totals.longestStreak).toBe(8);
    expect(digest.totals.bookedCount).toBe(15);
    expect(digest.totals.keptCount).toBe(9);
    expect(digest.totals.missedCount).toBe(6);

    const maths = digest.subjects.find((item) => item.name === 'Maths');
    const bio = digest.subjects.find((item) => item.name === 'Biology');
    expect(maths?.followThroughPct).toBe(100);
    expect(bio?.followThroughPct).toBe(14);
    expect(digest.bestHour?.hour).toBe(9);
    expect(digest.worstHour?.hour).toBe(22);

    const onAndOff = digest.plans.find((item) => item.plan === 'on-and-off');
    expect(onAndOff?.keptPct).toBe(100);
    expect(onAndOff?.breakAdherencePct).toBe(100);

    expect(digest.breaks.plannedCount).toBe(8);
    expect(digest.breaks.midSessionCount).toBe(3);
    expect(digest.breaks.avgOverrunMinutes).toBe(3);
    expect(digest.breaks.breaksPerFocusHour).toBeGreaterThan(0);

    const narrow = filterSessionsInRange(
      sessions,
      { fromDate: '2026-12-22', toDate: '2026-12-23' },
      NOON,
    );
    expect(narrow.length).toBeGreaterThan(0);
    expect(narrow.length).toBeLessThan(sessions.length);
  });

  it('formats range labels and summarizes previous reports cleanly', () => {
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
    const stored: StoredStudyReport = {
      id: 'rep-1',
      accountId: null,
      createdAt: NOON.toISOString(),
      rangeLabel: 'All sessions',
      fromDate: null,
      toDate: null,
      requestedModel: 'auto',
      resolvedModel: { id: 'auto', label: 'Auto', isFree: true },
      analytics: {
        ...baseDigest,
        totals: { ...baseDigest.totals, focusMinutes: 180, followThroughPct: 75 },
      },
      report: {
        title: 'Strong morning cadence',
        dataSufficiency: 'limited',
        dataNotice: 'Only 5 active days so far.',
        profileOverview: 'Steady morning learner.',
        comparisonToPrevious: null,
        highlights: [
          {
            category: 'strength',
            title: 'Reliable morning starts',
            evidence: '4 of 4 morning sessions kept',
            detail: 'Early blocks hold up.',
            action: 'Keep booking before noon.',
          },
          {
            category: 'warning',
            title: 'Late blocks slip',
            evidence: '1 of 4 after 21:00',
            detail: 'Energy drops late.',
            action: 'Move hard topics earlier.',
          },
        ],
        charts: [],
        closingQuote: {
          leadIn: 'But remember...',
          quote: 'Well begun is half done.',
          author: 'Aristotle',
        },
      },
      chat: [],
    };

    const summaries = summarizePreviousReports([stored]);
    expect(summaries).toEqual([
      {
        id: 'rep-1',
        createdAt: NOON.toISOString(),
        rangeLabel: 'All sessions',
        fromDate: null,
        toDate: null,
        title: 'Strong morning cadence',
        profileOverview: 'Steady morning learner.',
        strengths: ['Reliable morning starts'],
        warnings: ['Late blocks slip'],
        focusMinutes: 180,
        followThroughPct: 75,
      },
    ]);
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
});
