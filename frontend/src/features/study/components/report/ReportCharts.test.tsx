import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ReportChart } from '../../model/reportTypes';
import { ReportCharts } from './ReportCharts';

const SAMPLE_CHARTS: ReportChart[] = [
  {
    kind: 'bar',
    title: 'Minutes by subject',
    subtitle: 'Active focus only',
    unit: 'min',
    items: [
      { label: 'Linear Algebra', value: 120, detail: '3 kept', tone: 'studied' },
      { label: 'Biology', value: 45, tone: 'warning' },
    ],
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
    title: 'Weekly follow-through',
    unit: '%',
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
  it('renders bar, stacked_bar, trend, and columns chart types', () => {
    render(<ReportCharts charts={SAMPLE_CHARTS} />);

    expect(screen.getByText('Minutes by subject')).toBeInTheDocument();
    expect(screen.getByText('Linear Algebra')).toBeInTheDocument();
    expect(screen.getByText('120 min')).toBeInTheDocument();

    expect(screen.getByText('Focus vs breaks')).toBeInTheDocument();
    expect(screen.getByText('Focus')).toBeInTheDocument();
    expect(screen.getByText('Break')).toBeInTheDocument();

    expect(screen.getByRole('img', { name: 'Weekly follow-through' })).toBeInTheDocument();

    expect(screen.getByText('Plan effectiveness')).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('85%')).toBeInTheDocument();
  });

  it('returns nothing when charts list is empty', () => {
    const { container } = render(<ReportCharts charts={[]} />);
    expect(container.firstChild).toBeNull();
  });
});
