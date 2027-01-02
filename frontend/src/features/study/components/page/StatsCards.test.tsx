import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { SummaryMetrics } from '../../model/insights';
import { StatsCards } from './StatsCards';

const EMPTY_METRICS: SummaryMetrics = {
  focusSeconds: 0,
  breakSeconds: 0,
  sessionCount: 0,
  breakCount: 0,
  avgBreakSeconds: 0,
  focusShare: null,
  currentStreakDays: 0,
  bestStreakDays: 0,
  bookedKept: 0,
  bookedTotal: 0,
};

describe('StatsCards', () => {
  it.each([
    ['7d', 'No booked sessions · Last 7 days'],
    ['30d', 'No booked sessions · Last 30 days'],
    ['all', 'No booked sessions · All time'],
  ] as const)('renders complete empty follow-through text for %s', (range, expected) => {
    render(<StatsCards metrics={EMPTY_METRICS} range={range} />);
    expect(screen.getByText(expected)).toBeInTheDocument();
    expect(screen.queryByText('No booked sessions over')).toBeNull();
  });
});
