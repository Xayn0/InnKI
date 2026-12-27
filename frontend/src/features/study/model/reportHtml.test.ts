import { describe, expect, it } from 'vitest';
import { NOON } from '../testing/fixtures';
import { dayKey, formatMonthDay, formatTime } from './days';
import { buildStudyAnalyticsDigest } from './reportData';
import { buildReportHtml, reportFilename } from './reportHtml';
import type { StoredStudyReport } from './reportTypes';

function sampleReport(overrides: Partial<StoredStudyReport> = {}): StoredStudyReport {
  const analytics = buildStudyAnalyticsDigest({
    sessions: [],
    breaks: [],
    notebooks: [],
    fromDate: null,
    toDate: null,
    now: NOON,
  });
  return {
    id: 'rep-html-1',
    accountId: null,
    createdAt: '2026-12-23T12:00:00.000Z',
    rangeLabel: 'All sessions',
    fromDate: null,
    toDate: null,
    requestedModel: 'auto',
    resolvedModel: { id: 'auto', label: 'Auto', isFree: true },
    analytics: {
      ...analytics,
      totals: { ...analytics.totals, focusMinutes: 145, sessionCount: 4, followThroughPct: 80 },
    },
    report: {
      title: 'Steady morning momentum',
      dataSufficiency: 'limited',
      dataNotice: 'Only 4 sessions recorded in this period.',
      profileOverview: 'You show up reliably before noon and taper off at night.',
      comparisonToPrevious: {
        summary: 'Morning follow-through rose from 60% to 80%.',
        improved: ['Morning follow-through'],
        worsening: ['Late-night sessions'],
        steady: ['Pomodoro break length'],
      },
      highlights: [
        {
          category: 'strength',
          title: 'Early sessions stick',
          evidence: '3 of 3 morning bookings kept',
          detail: 'You keep promises made before noon.',
          action: 'Reserve tough notebooks for 09:00.',
        },
      ],
      charts: [
        {
          kind: 'bar',
          title: 'Minutes by subject',
          unit: 'min',
          items: [{ label: 'Maths', value: 100, tone: 'studied' }],
        },
        {
          kind: 'stacked_bar',
          title: 'Focus vs breaks',
          unit: 'min',
          series: ['Focus', 'Break'],
          items: [{ label: 'Mon', primary: 50, secondary: 10 }],
        },
        {
          kind: 'trend',
          title: 'Daily focus',
          unit: 'min',
          points: [
            { label: 'Mon', value: 45 },
            { label: 'Tue', value: 60 },
          ],
        },
        {
          kind: 'columns',
          title: 'Plan comparison',
          headers: ['Plan', 'Kept'],
          rows: [['Pomodoro', '80%']],
        },
      ],
      closingQuote: {
        leadIn: 'But remember...',
        quote: 'We are what we repeatedly do.',
        author: 'Will Durant',
      },
    },
    chat: [
      {
        id: 'm1',
        role: 'user',
        text: 'Why did night sessions slip?',
        createdAt: NOON.toISOString(),
      },
      {
        id: 'm2',
        role: 'assistant',
        text: 'You only kept 1 of 4 after 21:00.',
        createdAt: NOON.toISOString(),
      },
    ],
    ...overrides,
  };
}

describe('reportHtml', () => {
  it('renders a standalone HTML report with inline SVG charts and zero script tags', () => {
    const html = buildReportHtml(sampleReport());

    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain('<svg');
    expect(html).toContain('Steady morning momentum');
    expect(html).toContain('Since last report');
    expect(html).toContain('Will Durant');
    expect(html).toContain('Discussion notes');
    expect(html).toContain('Plan comparison');
  });

  it('escapes HTML and XSS payloads in every user and AI text field', () => {
    const xss = '<script>alert("xss")</script><img src=x onerror=alert(1)>';
    const entry = sampleReport();
    entry.report.title = xss;
    entry.report.profileOverview = `Profile ${xss}`;
    entry.report.closingQuote.quote = xss;
    entry.report.highlights[0]!.detail = xss;
    entry.chat[0]!.text = xss;

    const html = buildReportHtml(entry);

    expect(html).not.toMatch(/<script/i);
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
  });

  it('generates a clean download filename and local timestamp', () => {
    const createdAt = '2026-12-23T23:30:00.000Z';
    const localDate = new Date(createdAt);
    const entry = sampleReport({ createdAt });
    expect(reportFilename(entry)).toBe(
      `innki-study-review-steady-morning-momentum-${dayKey(localDate)}.html`,
    );
    const html = buildReportHtml(entry);
    expect(html).toContain(
      `Generated: ${formatMonthDay(localDate)}, ${localDate.getFullYear()} at ${formatTime(localDate)}`,
    );
  });
});
