import { assertNever } from '@/shared/lib/assert';
import { cn } from '@/shared/lib/cn';
import { formatChartUnitValue, isPercentUnit } from '../../model/reportFormat';
import type {
  BarChart,
  ChartTone,
  ColumnsChart,
  ReportChart,
  StackedBarChart,
  TrendChart,
} from '../../model/reportTypes';

const TONE_BAR_CLASSES: Record<ChartTone, string> = {
  accent: 'bg-accent',
  studied: 'bg-studied',
  warning: 'bg-warning',
  danger: 'bg-danger',
};

interface ReportChartsProps {
  charts: readonly ReportChart[];
}

export function ReportCharts({ charts }: ReportChartsProps) {
  if (charts.length === 0) return null;

  return (
    <section aria-labelledby="report-charts-heading" className="space-y-3">
      <h3 id="report-charts-heading" className="text-sm font-semibold text-fg">
        Key charts
      </h3>
      <div className="grid gap-4 md:grid-cols-2">
        {charts.map((chart, index) => (
          <ChartCard key={`${chart.kind}-${chart.title}-${index}`} chart={chart} />
        ))}
      </div>
    </section>
  );
}

function ChartCard({ chart }: { chart: ReportChart }) {
  return (
    <article className="flex flex-col rounded-xl border border-border bg-surface-raised p-4 shadow-xs">
      <div className="mb-3">
        <h4 className="text-sm font-semibold text-fg text-balance">{chart.title}</h4>
        {chart.subtitle && <p className="mt-0.5 text-xs text-fg-muted">{chart.subtitle}</p>}
      </div>
      {renderChartBody(chart)}
    </article>
  );
}

function renderChartBody(chart: ReportChart) {
  switch (chart.kind) {
    case 'bar':
      return <BarChartView chart={chart} />;
    case 'stacked_bar':
      return <StackedBarChartView chart={chart} />;
    case 'trend':
      return <TrendChartView chart={chart} />;
    case 'columns':
      return <ColumnsChartView chart={chart} />;
    default:
      return assertNever(chart);
  }
}

function BarChartView({ chart }: { chart: BarChart }) {
  const max = isPercentUnit(chart.unit)
    ? Math.max(100, ...chart.items.map((item) => item.value))
    : Math.max(1, ...chart.items.map((item) => item.value));

  return (
    <ul className="space-y-2.5">
      {chart.items.map((item, index) => {
        const widthPct = item.value === 0 ? 0 : Math.max(2, Math.round((item.value / max) * 100));
        const barTone = TONE_BAR_CLASSES[item.tone ?? 'accent'];
        return (
          <li key={`${item.label}-${index}`} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="min-w-0 truncate font-medium text-fg">{item.label}</span>
              <span className="shrink-0 font-medium text-fg-muted tabular-nums">
                {formatChartUnitValue(item.value, chart.unit)}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-active">
              {item.value > 0 && (
                <div
                  style={{ width: `${widthPct}%` }}
                  className={cn('h-full rounded-full transition-all', barTone)}
                />
              )}
            </div>
            {item.detail && <p className="text-[11px] text-fg-muted">{item.detail}</p>}
          </li>
        );
      })}
    </ul>
  );
}

function StackedBarChartView({ chart }: { chart: StackedBarChart }) {
  const max = Math.max(1, ...chart.items.map((item) => item.primary + item.secondary));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-xs text-fg-muted">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-xs bg-accent" />
          {chart.series[0]}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-xs bg-warning" />
          {chart.series[1]}
        </span>
      </div>
      <ul className="space-y-2.5">
        {chart.items.map((item, index) => {
          const total = item.primary + item.secondary;
          const primaryPct = (item.primary / max) * 100;
          const secondaryPct = (item.secondary / max) * 100;
          return (
            <li key={`${item.label}-${index}`} className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="min-w-0 truncate font-medium text-fg">{item.label}</span>
                <span className="shrink-0 text-fg-muted tabular-nums">
                  {formatChartUnitValue(total, chart.unit)}
                </span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-active">
                {item.primary > 0 && (
                  <div
                    style={{ width: `${Math.max(2, primaryPct)}%` }}
                    className="h-full bg-accent"
                    title={`${chart.series[0]}: ${formatChartUnitValue(item.primary, chart.unit)}`}
                  />
                )}
                {item.secondary > 0 && (
                  <div
                    style={{ width: `${Math.max(2, secondaryPct)}%` }}
                    className="h-full bg-warning"
                    title={`${chart.series[1]}: ${formatChartUnitValue(item.secondary, chart.unit)}`}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function TrendChartView({ chart }: { chart: TrendChart }) {
  const width = 380;
  const height = 148;
  const padLeft = 56;
  const padRight = 16;
  const padTop = 12;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const max = isPercentUnit(chart.unit)
    ? Math.max(100, ...chart.points.map((point) => point.value))
    : Math.max(1, ...chart.points.map((point) => point.value));

  const coords = chart.points.map((point, index) => {
    const x =
      chart.points.length === 1
        ? padLeft + plotW / 2
        : padLeft + (index / (chart.points.length - 1)) * plotW;
    const y = padTop + plotH - (point.value / max) * plotH;
    return { x, y, point };
  });

  const polyline = coords.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const labelStep = Math.max(1, Math.ceil(coords.length / 5));
  const lastX = coords.at(-1)?.x ?? padLeft;
  const showLabelAt = (index: number): boolean => {
    if (index === 0 || index === coords.length - 1) return true;
    if (index % labelStep !== 0) return false;
    if (labelStep > 1 && coords.length - 1 - index <= Math.floor(labelStep / 2)) return false;
    return lastX - coords[index]!.x >= 44;
  };

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={chart.title}
      className="h-auto w-full overflow-visible"
    >
      <line
        x1={padLeft}
        y1={padTop}
        x2={width - padRight}
        y2={padTop}
        className="stroke-border"
        strokeWidth="1"
      />
      <line
        x1={padLeft}
        y1={padTop + plotH / 2}
        x2={width - padRight}
        y2={padTop + plotH / 2}
        className="stroke-border"
        strokeDasharray="3 3"
        strokeWidth="1"
      />
      <line
        x1={padLeft}
        y1={padTop + plotH}
        x2={width - padRight}
        y2={padTop + plotH}
        className="stroke-border"
        strokeWidth="1"
      />
      <text
        x={padLeft - 6}
        y={padTop + 4}
        textAnchor="end"
        className="fill-fg-muted text-[10px] tabular-nums"
      >
        {formatChartUnitValue(max, chart.unit)}
      </text>
      <text
        x={padLeft - 6}
        y={padTop + plotH + 4}
        textAnchor="end"
        className="fill-fg-muted text-[10px] tabular-nums"
      >
        0
      </text>
      {coords.length > 1 && (
        <polyline
          fill="none"
          points={polyline}
          className="stroke-accent"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {coords.map(({ x, y, point }, index) => (
        <g key={`${point.label}-${index}`}>
          <circle cx={x} cy={y} r="3.5" className="fill-accent">
            <title>{`${point.label}: ${formatChartUnitValue(point.value, chart.unit)}`}</title>
          </circle>
          {showLabelAt(index) && (
            <text x={x} y={height - 6} textAnchor="middle" className="fill-fg-muted text-[10px]">
              {trimLabel(point.label, 9)}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

function ColumnsChartView({ chart }: { chart: ColumnsChart }) {
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-border text-fg-muted">
            {chart.headers.map((header, index) => (
              <th key={`${header}-${index}`} className="py-1.5 pr-3 font-medium last:pr-0">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {chart.rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-b border-border last:border-b-0">
              {row.map((cell, cellIndex) => (
                <td
                  key={cellIndex}
                  className={cn(
                    'py-2 pr-3 align-top last:pr-0 tabular-nums',
                    cellIndex === 0 ? 'font-medium text-fg' : 'text-fg-muted',
                  )}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function trimLabel(label: string, max: number): string {
  return label.length <= max ? label : `${label.slice(0, max - 1)}…`;
}
