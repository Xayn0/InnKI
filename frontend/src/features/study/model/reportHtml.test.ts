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
      profileOverview: 'You show up reliably before noon.\n\nLate-night blocks slip quickly.',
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
          unit: 'minutes',
          items: [
            { label: 'Maths', value: 100, detail: '3 of 3 kept', tone: 'studied' },
            { label: 'Biology', value: 0, detail: '0 of 2 kept', tone: 'danger' },
          ],
        },
        {
          kind: 'stacked_bar',
          title: 'Focus vs breaks',
          unit: 'Count',
          series: ['Focus', 'Break'],
          items: [{ label: 'Mon', primary: 1, secondary: 1 }],
        },
        {
          kind: 'trend',
          title: 'Daily focus',
          unit: 'Percent',
          points: Array.from({ length: 14 }, (_, idx) => ({
            label: `Dec ${idx + 1}`,
            value: 50 + idx * 3,
          })),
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
  it('renders a standalone HTML report with polished SVGs, print light palette, paragraphs, and aligned headings', () => {
    const html = buildReportHtml(sampleReport());

    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain('<svg');
    expect(html).toContain('Steady morning momentum');
    expect(html).toContain('Since last report');
    expect(html).toContain('>Worsening</h3>');
    expect(html).toContain('>Steady</h3>');
    expect(html).toContain('<h2>Insights &amp; next moves</h2>');
    expect(html).toContain(
      '<p class="overview">You show up reliably before noon.</p><p class="overview">Late-night blocks slip quickly.</p>',
    );
    expect(html).toContain('3 of 3 kept');
    expect(html).toContain('100 min');
    expect(html).toContain('2 sessions');
    expect(html).toContain('<title>Focus: 1 session</title>');
    expect(html).toContain('<title>Break: 1 session</title>');
    expect(html).toContain('<title>Dec 1: 50%</title>');
    expect(html).toContain('stroke-dasharray="3 3"');
    expect(html).toContain('minmax(min(320px, 100%), 1fr)');
    expect(html).toContain('<div class="table-wrap"><table class="data-table">');
    expect(html).toContain('@media print {\n  :root {\n    color-scheme: light;');
    expect(html).toContain('Will Durant');
    expect(html).toContain('Discussion notes');
    expect(html).toContain('Plan comparison');

    const biologyRow = html.slice(html.indexOf('Biology'), html.indexOf('0 of 2 kept') + 40);
    expect(biologyRow).not.toContain('fill="var(--danger)"');

    const trendSvg = html.slice(html.indexOf('aria-label="Daily focus"'));
    const trendEnd = trendSvg.indexOf('</svg>');
    const trendChunk = trendSvg.slice(0, trendEnd);
    expect(trendChunk).toContain('>Dec 14</text>');
    expect(trendChunk).not.toContain('>Dec 13</text>');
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

  it('scales percentage bar charts against 100 rather than the largest item', () => {
    const entry = sampleReport();
    entry.report.charts = [
      {
        kind: 'bar',
        title: 'Follow-Through by Subject',
        unit: '%',
        items: [
          { label: 'Linear Algebra', value: 90, detail: '9 kept of 10 booked', tone: 'studied' },
          { label: 'Algorithms', value: 30, detail: '3 kept of 10 booked', tone: 'danger' },
        ],
      },
    ];

    const html = buildReportHtml(entry);
    expect(html).toContain('width="198" height="14" rx="4" fill="var(--studied)"');
    expect(html).toContain('width="66" height="14" rx="4" fill="var(--danger)"');
  });
});
