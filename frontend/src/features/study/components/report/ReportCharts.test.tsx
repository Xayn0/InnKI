import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ReportChart } from '../../model/reportTypes';
import { ReportCharts } from './ReportCharts';

const SAMPLE_CHARTS: ReportChart[] = [
  {
    kind: 'bar',
    title: 'Minutes by subject',
    subtitle: 'Active focus only',
    unit: 'minutes',
    items: [
      { label: 'Linear Algebra', value: 120, detail: '3 kept', tone: 'studied' },
      { label: 'Biology', value: 45, tone: 'warning' },
    ],
  },
  {
    kind: 'stacked_bar',
    title: 'Sessions by outcome',
    unit: 'Count',
    series: ['Kept', 'Missed'],
    items: [
      { label: 'Mon', primary: 1, secondary: 0 },
      { label: 'Tue', primary: 3, secondary: 2 },
    ],
  },
  {
    kind: 'trend',
    title: 'Weekly follow-through',
    unit: 'Percent',
    points: [
      { label: 'W1', value: 55 },
      { label: 'W2', value: 80 },
    ],
  },
  {
    kind: 'columns',
    title: 'Plan effectiveness',
    headers: ['Plan', 'Kept %'],
    rows: [
      ['Pomodoro', '85%'],
      ['Deep work', '60%'],
    ],
  },
];

describe('ReportCharts', () => {
  it('renders bar, stacked_bar, trend, and columns chart types with normalized units', () => {
    render(<ReportCharts charts={SAMPLE_CHARTS} />);

    expect(screen.getByText('Minutes by subject')).toBeInTheDocument();
    expect(screen.getByText('Linear Algebra')).toBeInTheDocument();
    expect(screen.getByText('120 min')).toBeInTheDocument();
    expect(screen.getByText('3 kept')).toBeInTheDocument();

    expect(screen.getByText('Sessions by outcome')).toBeInTheDocument();
    expect(screen.getByText('1 session')).toBeInTheDocument();
    expect(screen.getByText('5 sessions')).toBeInTheDocument();

    expect(screen.getByRole('img', { name: 'Weekly follow-through' })).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByText('W2: 80%')).toBeInTheDocument();

    expect(screen.getByText('Plan effectiveness')).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('85%')).toBeInTheDocument();
  });

  it('returns nothing when charts list is empty', () => {
    const { container } = render(<ReportCharts charts={[]} />);
    expect(container.firstChild).toBeNull();
  });
});
