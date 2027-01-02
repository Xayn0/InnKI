import { assertNever } from '@/shared/lib/assert';
import { escapeHtml } from '@/shared/lib/escapeHtml';
import { dayKey, formatMinutes, formatMonthDay, formatTime } from './days';
import { formatChartUnitValue, isPercentUnit } from './reportFormat';
import type {
  BarChart,
  ChartTone,
  ColumnsChart,
  HighlightCategory,
  ReportChart,
  ReportHighlight,
  StackedBarChart,
  StoredStudyReport,
  TrendChart,
} from './reportTypes';

const CATEGORY_LABELS: Record<HighlightCategory, string> = {
  strength: 'Strength',
  pattern: 'Pattern',
  warning: 'Warning',
  experiment: 'Experiment',
};

const TONE_VARS: Record<ChartTone, string> = {
  accent: 'var(--accent)',
  studied: 'var(--studied)',
  warning: 'var(--warning)',
  danger: 'var(--danger)',
};

export function reportFilename(entry: StoredStudyReport): string {
  const parsed = new Date(entry.createdAt);
  const datePart = Number.isNaN(parsed.getTime())
    ? entry.createdAt.slice(0, 10) || 'report'
    : dayKey(parsed);
  const slug = entry.report.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `innki-study-review-${slug || 'report'}-${datePart}.html`;
}

export function buildReportHtml(entry: StoredStudyReport): string {
  const { report, analytics, resolvedModel, rangeLabel, createdAt, chat } = entry;
  const generatedLabel = formatTimestamp(createdAt);
  const kpis = [
    { label: 'Focus time', value: formatMinutes(analytics.totals.focusMinutes) },
    { label: 'Sessions', value: String(analytics.totals.sessionCount) },
    {
      label: 'Follow-through',
      value:
        analytics.totals.followThroughPct === null ? '—' : `${analytics.totals.followThroughPct}%`,
    },
    { label: 'Active days', value: String(analytics.totals.activeDays) },
  ];

  const sections: string[] = [];
  if (report.dataSufficiency !== 'sufficient' && report.dataNotice) {
    sections.push(
      `<aside class="notice" role="note"><strong>Data note (${safeText(report.dataSufficiency)}):</strong> ${safeText(report.dataNotice)}</aside>`,
    );
  }

  sections.push(
    `<section class="card profile"><p class="eyebrow">Profile overview</p>${renderParagraphs(report.profileOverview, 'overview')}</section>`,
  );

  if (report.comparisonToPrevious) {
    const cmp = report.comparisonToPrevious;
    const groups = [
      renderDeltaGroup('Improved', cmp.improved, 'studied'),
      renderDeltaGroup('Worsening', cmp.worsening, 'danger'),
      renderDeltaGroup('Steady', cmp.steady, 'accent'),
    ].filter(Boolean);
    sections.push(
      `<section class="card"><h2>Since last report</h2><p class="summary">${safeText(cmp.summary)}</p>${
        groups.length > 0 ? `<div class="delta-grid">${groups.join('')}</div>` : ''
      }</section>`,
    );
  }

  if (report.charts.length > 0) {
    sections.push(
      `<section class="section"><h2>Key charts</h2><div class="charts-grid">${report.charts
        .map(renderChartHtml)
        .join('')}</div></section>`,
    );
  }

  if (report.highlights.length > 0) {
    sections.push(
      `<section class="section"><h2>Insights &amp; next moves</h2><div class="highlights-grid">${report.highlights
        .map(renderHighlightHtml)
        .join('')}</div></section>`,
    );
  }

  sections.push(
    `<figure class="quote"><p class="quote-lead">${safeText(report.closingQuote.leadIn)}</p><blockquote>“${safeText(report.closingQuote.quote)}”</blockquote><figcaption>— ${safeText(report.closingQuote.author)}</figcaption></figure>`,
  );

  if (chat.length > 0) {
    const turns = chat
      .map(
        (turn) =>
          `<div class="turn turn-${turn.role}"><span class="turn-role">${turn.role === 'user' ? 'You' : 'Coach'}</span><p>${safeText(turn.text).replaceAll('\n', '<br />')}</p></div>`,
      )
      .join('');
    sections.push(
      `<section class="section"><h2>Discussion notes</h2><div class="chat-log">${turns}</div></section>`,
    );
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${safeText(report.title)} — InnKI Performance Review</title>
<style>
:root {
  color-scheme: light dark;
  --bg: #fcfbf9;
  --surface: #ffffff;
  --subtle: #f6f5f1;
  --border: rgba(62, 57, 46, 0.12);
  --fg: #35332e;
  --muted: #65625a;
  --accent: #2a6cb5;
  --accent-soft: rgba(42, 108, 181, 0.1);
  --studied: #2f8f5f;
  --studied-soft: rgba(47, 143, 95, 0.14);
  --warning: #a85a0c;
  --warning-soft: rgba(168, 90, 12, 0.12);
  --danger: #c4392f;
  --danger-soft: rgba(196, 57, 47, 0.1);
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #232220;
    --surface: #2d2c29;
    --subtle: #1e1d1b;
    --border: rgba(250, 245, 232, 0.12);
    --fg: #e6e3dc;
    --muted: #afaba2;
    --accent: #7bb0e2;
    --accent-soft: rgba(123, 176, 226, 0.16);
    --studied: #4aa577;
    --studied-soft: rgba(74, 165, 119, 0.18);
    --warning: #e5a356;
    --warning-soft: rgba(229, 163, 86, 0.16);
    --danger: #f2796d;
    --danger-soft: rgba(242, 121, 109, 0.16);
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--fg);
  font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
  line-height: 1.6;
  padding: 32px 20px 64px;
}
main { max-width: 860px; margin: 0 auto; display: flex; flex-direction: column; gap: 24px; }
header.hero { border-bottom: 1px solid var(--border); padding-bottom: 20px; }
.eyebrow { margin: 0 0 6px; font-size: 12px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); }
h1 { margin: 0; font-size: 28px; line-height: 1.25; }
h2 { margin: 0 0 12px; font-size: 18px; line-height: 1.3; }
h3 { margin: 0; font-size: 15px; line-height: 1.35; }
.meta { margin: 10px 0 0; font-size: 13px; color: var(--muted); display: flex; flex-wrap: wrap; gap: 8px 16px; }
.kpis { margin-top: 18px; display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; }
.kpi { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; }
.kpi-label { font-size: 12px; color: var(--muted); display: block; }
.kpi-value { font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 20px; }
.profile { background: var(--subtle); }
.overview { margin: 0; font-size: 16px; line-height: 1.65; }
.overview + .overview { margin-top: 10px; }
.notice { background: var(--warning-soft); border: 1px solid var(--warning); color: var(--fg); border-radius: 10px; padding: 14px 16px; font-size: 14px; }
.summary { margin: 0 0 14px; color: var(--fg); }
.delta-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr)); gap: 14px; }
.delta-col { background: var(--subtle); border-radius: 8px; padding: 12px 14px; }
.delta-col h3 { font-size: 13px; margin-bottom: 8px; }
.delta-col ul { margin: 0; padding-left: 18px; font-size: 13px; }
.delta-col li + li { margin-top: 4px; }
.tone-studied { color: var(--studied); }
.tone-danger { color: var(--danger); }
.tone-accent { color: var(--accent); }
.charts-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr)); gap: 16px; }
.chart-card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px; }
.chart-sub { margin: 4px 0 12px; font-size: 12px; color: var(--muted); }
.chart-svg { width: 100%; height: auto; display: block; overflow: visible; }
.legend { display: flex; gap: 14px; font-size: 12px; color: var(--muted); margin-bottom: 10px; }
.legend-item { display: inline-flex; align-items: center; gap: 6px; }
.swatch { width: 10px; height: 10px; border-radius: 2px; display: inline-block; }
.table-wrap { overflow-x: auto; }
table.data-table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 8px; }
table.data-table th, table.data-table td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); }
table.data-table th { font-size: 12px; color: var(--muted); font-weight: 600; }
.highlights-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(260px, 100%), 1fr)); gap: 14px; }
.highlight { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: 8px; }
.badge { align-self: flex-start; font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; }
.badge-strength { background: var(--studied-soft); color: var(--studied); }
.badge-pattern { background: var(--accent-soft); color: var(--accent); }
.badge-warning { background: var(--warning-soft); color: var(--warning); }
.badge-experiment { background: var(--subtle); color: var(--fg); border: 1px solid var(--border); }
.evidence { margin: 0; font-size: 12px; font-weight: 600; color: var(--muted); }
.detail { margin: 0; font-size: 14px; }
.action { margin: 0; font-size: 13px; padding-top: 8px; border-top: 1px solid var(--border); color: var(--fg); }
.quote { margin: 0; background: var(--subtle); border-left: 3px solid var(--accent); border-radius: 0 12px 12px 0; padding: 18px 20px; }
.quote-lead { margin: 0 0 6px; font-size: 12px; font-weight: 600; color: var(--accent); }
.quote blockquote { margin: 0; font-size: 17px; font-style: italic; line-height: 1.5; }
.quote figcaption { margin-top: 8px; font-size: 13px; color: var(--muted); }
.chat-log { display: flex; flex-direction: column; gap: 10px; }
.turn { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; }
.turn-user { background: var(--accent-soft); border-color: transparent; }
.turn-role { display: block; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); margin-bottom: 4px; }
.turn p { margin: 0; font-size: 14px; }
@media print {
  :root {
    color-scheme: light;
    --bg: #ffffff;
    --surface: #ffffff;
    --subtle: #f6f5f1;
    --border: rgba(62, 57, 46, 0.16);
    --fg: #1f1e1b;
    --muted: #57544d;
    --accent: #2a6cb5;
    --accent-soft: rgba(42, 108, 181, 0.1);
    --studied: #2f8f5f;
    --studied-soft: rgba(47, 143, 95, 0.14);
    --warning: #a85a0c;
    --warning-soft: rgba(168, 90, 12, 0.12);
    --danger: #c4392f;
    --danger-soft: rgba(196, 57, 47, 0.1);
  }
  body { background: var(--bg); color: var(--fg); padding: 0; }
  .card, .chart-card, .highlight { break-inside: avoid; }
}
</style>
</head>
<body>
<main>
  <header class="hero">
    <p class="eyebrow">InnKI Study Performance Review</p>
    <h1>${safeText(report.title)}</h1>
    <div class="meta">
      <span>Range: ${safeText(rangeLabel)}</span>
      <span>Generated: ${safeText(generatedLabel)}</span>
      <span>Model: ${safeText(resolvedModel.label)}</span>
    </div>
    <div class="kpis">
      ${kpis
        .map(
          (kpi) =>
            `<div class="kpi"><span class="kpi-label">${safeText(kpi.label)}</span><span class="kpi-value">${safeText(kpi.value)}</span></div>`,
        )
        .join('')}
    </div>
  </header>
  ${sections.join('\n  ')}
</main>
</body>
</html>`;
}

function renderParagraphs(text: string, className: string): string {
  const paragraphs = text
    .split(/\r?\n\s*\r?\n/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (paragraphs.length === 0) return `<p class="${className}"></p>`;
  return paragraphs
    .map((part) => `<p class="${className}">${safeText(part).replaceAll('\n', '<br />')}</p>`)
    .join('');
}

function renderDeltaGroup(
  label: string,
  items: readonly string[],
  tone: 'studied' | 'danger' | 'accent',
): string {
  if (items.length === 0) return '';
  return `<div class="delta-col"><h3 class="tone-${tone}">${safeText(label)}</h3><ul>${items
    .map((item) => `<li>${safeText(item)}</li>`)
    .join('')}</ul></div>`;
}

function renderHighlightHtml(item: ReportHighlight): string {
  return `<article class="highlight">
    <span class="badge badge-${item.category}">${safeText(CATEGORY_LABELS[item.category])}</span>
    <h3>${safeText(item.title)}</h3>
    <p class="evidence">${safeText(item.evidence)}</p>
    <p class="detail">${safeText(item.detail)}</p>
    <p class="action"><strong>Next step:</strong> ${safeText(item.action)}</p>
  </article>`;
}

function renderChartHtml(chart: ReportChart): string {
  const header = `<h3>${safeText(chart.title)}</h3>${
    chart.subtitle ? `<p class="chart-sub">${safeText(chart.subtitle)}</p>` : ''
  }`;
  switch (chart.kind) {
    case 'bar':
      return `<article class="chart-card">${header}${renderBarSvg(chart)}</article>`;
    case 'stacked_bar':
      return `<article class="chart-card">${header}${renderStackedBarSvg(chart)}</article>`;
    case 'trend':
      return `<article class="chart-card">${header}${renderTrendSvg(chart)}</article>`;
    case 'columns':
      return `<article class="chart-card">${header}${renderColumnsTable(chart)}</article>`;
    default:
      return assertNever(chart);
  }
}

function renderBarSvg(chart: BarChart): string {
  const max = isPercentUnit(chart.unit)
    ? Math.max(100, ...chart.items.map((item) => item.value))
    : Math.max(1, ...chart.items.map((item) => item.value));
  const labelWidth = 120;
  const barWidth = 220;
  const valueX = labelWidth + barWidth + 10;
  const totalWidth = 460;
  let currentY = 4;
  const rows = chart.items
    .map((item) => {
      const y = currentY;
      const hasDetail = Boolean(item.detail && item.detail.trim());
      currentY += hasDetail ? 46 : 32;
      const fill = TONE_VARS[item.tone ?? 'accent'];
      const valueLabel = formatChartUnitValue(item.value, chart.unit);
      const barRect =
        item.value > 0
          ? `<rect x="${labelWidth}" y="5" width="${Math.max(2, Math.round((item.value / max) * barWidth))}" height="14" rx="4" fill="${fill}" />`
          : '';
      const detailText = hasDetail
        ? `<text x="${labelWidth}" y="34" font-size="11" fill="var(--muted)">${safeText(trimLabel(item.detail!.trim(), 56))}</text>`
        : '';
      const tooltip = hasDetail
        ? `${item.label}: ${valueLabel} — ${item.detail!.trim()}`
        : `${item.label}: ${valueLabel}`;
      return `<g transform="translate(0,${y})">
        <title>${safeText(tooltip)}</title>
        <text x="0" y="16" font-size="12" fill="var(--fg)">${safeText(trimLabel(item.label, 18))}</text>
        <rect x="${labelWidth}" y="5" width="${barWidth}" height="14" rx="4" fill="var(--subtle)" />
        ${barRect}
        <text x="${valueX}" y="16" font-size="12" fill="var(--muted)">${safeText(valueLabel)}</text>
        ${detailText}
      </g>`;
    })
    .join('');
  const height = Math.max(40, currentY + 4);
  return `<svg class="chart-svg" viewBox="0 0 ${totalWidth} ${height}" role="img" aria-label="${safeText(chart.title)}">${rows}</svg>`;
}

function renderStackedBarSvg(chart: StackedBarChart): string {
  const max = Math.max(1, ...chart.items.map((item) => item.primary + item.secondary));
  const rowHeight = 32;
  const height = Math.max(40, chart.items.length * rowHeight + 8);
  const labelWidth = 120;
  const barWidth = 220;
  const valueX = labelWidth + barWidth + 10;
  const totalWidth = 460;
  const rows = chart.items
    .map((item, index) => {
      const y = index * rowHeight + 4;
      const total = item.primary + item.secondary;
      const totalW = total > 0 ? Math.min(barWidth, Math.round((total / max) * barWidth)) : 0;
      const primaryCap = item.secondary > 0 && totalW > 1 ? totalW - 1 : totalW;
      const primaryW =
        item.primary > 0
          ? Math.min(primaryCap, Math.max(1, Math.round((item.primary / max) * barWidth)))
          : 0;
      const secondaryW = item.secondary > 0 ? Math.max(0, totalW - primaryW) : 0;
      const totalLabel = formatChartUnitValue(total, chart.unit);
      const primaryTitle = `${chart.series[0]}: ${formatChartUnitValue(item.primary, chart.unit)}`;
      const secondaryTitle = `${chart.series[1]}: ${formatChartUnitValue(item.secondary, chart.unit)}`;
      return `<g transform="translate(0,${y})">
        <text x="0" y="16" font-size="12" fill="var(--fg)">${safeText(trimLabel(item.label, 18))}</text>
        <rect x="${labelWidth}" y="5" width="${barWidth}" height="14" rx="4" fill="var(--subtle)" />
        ${primaryW > 0 ? `<rect x="${labelWidth}" y="5" width="${primaryW}" height="14" rx="3" fill="var(--accent)"><title>${safeText(primaryTitle)}</title></rect>` : ''}
        ${secondaryW > 0 ? `<rect x="${labelWidth + primaryW}" y="5" width="${secondaryW}" height="14" rx="3" fill="var(--warning)"><title>${safeText(secondaryTitle)}</title></rect>` : ''}
        <text x="${valueX}" y="16" font-size="12" fill="var(--muted)">${safeText(totalLabel)}</text>
      </g>`;
    })
    .join('');
  const legend = `<div class="legend">
    <span class="legend-item"><span class="swatch" style="background:var(--accent)"></span>${safeText(chart.series[0])}</span>
    <span class="legend-item"><span class="swatch" style="background:var(--warning)"></span>${safeText(chart.series[1])}</span>
  </div>`;
  return `${legend}<svg class="chart-svg" viewBox="0 0 ${totalWidth} ${height}" role="img" aria-label="${safeText(chart.title)}">${rows}</svg>`;
}

function renderTrendSvg(chart: TrendChart): string {
  const width = 460;
  const height = 164;
  const padLeft = 64;
  const padRight = 20;
  const padTop = 14;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const midY = Math.round((padTop + plotH / 2) * 10) / 10;
  const max = isPercentUnit(chart.unit)
    ? Math.max(100, ...chart.points.map((point) => point.value))
    : Math.max(1, ...chart.points.map((point) => point.value));
  const coords = chart.points.map((point, index) => {
    const x =
      chart.points.length === 1
        ? padLeft + plotW / 2
        : padLeft + (index / (chart.points.length - 1)) * plotW;
    const y = padTop + plotH - (point.value / max) * plotH;
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, point };
  });
  const polyline = coords.map(({ x, y }) => `${x},${y}`).join(' ');
  const dots = coords
    .map(
      ({ x, y, point }) =>
        `<circle cx="${x}" cy="${y}" r="3.5" fill="var(--accent)"><title>${safeText(`${point.label}: ${formatChartUnitValue(point.value, chart.unit)}`)}</title></circle>`,
    )
    .join('');
  const step = Math.max(1, Math.ceil(coords.length / 6));
  const lastX = coords.at(-1)?.x ?? padLeft;
  const labels = coords
    .filter((_, index) => {
      if (index === 0 || index === coords.length - 1) return true;
      if (index % step !== 0) return false;
      if (step > 1 && coords.length - 1 - index <= Math.floor(step / 2)) return false;
      return lastX - coords[index]!.x >= 48;
    })
    .map(
      ({ x, point }) =>
        `<text x="${x}" y="${height - 8}" text-anchor="middle" font-size="10" fill="var(--muted)">${safeText(trimLabel(point.label, 10))}</text>`,
    )
    .join('');
  return `<svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${safeText(chart.title)}">
    <line x1="${padLeft}" y1="${padTop}" x2="${width - padRight}" y2="${padTop}" stroke="var(--border)" />
    <line x1="${padLeft}" y1="${midY}" x2="${width - padRight}" y2="${midY}" stroke="var(--border)" stroke-dasharray="3 3" />
    <line x1="${padLeft}" y1="${padTop + plotH}" x2="${width - padRight}" y2="${padTop + plotH}" stroke="var(--border)" />
    <text x="${padLeft - 6}" y="${padTop + 4}" text-anchor="end" font-size="10" fill="var(--muted)">${safeText(formatChartUnitValue(max, chart.unit))}</text>
    <text x="${padLeft - 6}" y="${padTop + plotH + 4}" text-anchor="end" font-size="10" fill="var(--muted)">0</text>
    ${coords.length > 1 ? `<polyline fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="${polyline}" />` : ''}
    ${dots}
    ${labels}
  </svg>`;
}

function renderColumnsTable(chart: ColumnsChart): string {
  const head = chart.headers.map((header) => `<th>${safeText(header)}</th>`).join('');
  const body = chart.rows
    .map((row) => `<tr>${row.map((cell) => `<td>${safeText(cell)}</td>`).join('')}</tr>`)
    .join('');
  return `<div class="table-wrap"><table class="data-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function safeText(value: string): string {
  return escapeHtml(value).replaceAll("'", '&#39;');
}

function trimLabel(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${formatMonthDay(date)}, ${date.getFullYear()} at ${formatTime(date)}`;
}
