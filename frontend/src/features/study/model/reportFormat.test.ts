import { describe, expect, it } from 'vitest';
import { formatChartUnitValue } from './reportFormat';

describe('formatChartUnitValue', () => {
  it('normalizes percent, count/sessions, and minute unit labels consistently', () => {
    expect(formatChartUnitValue(90, 'Percent')).toBe('90%');
    expect(formatChartUnitValue(90, 'percent')).toBe('90%');
    expect(formatChartUnitValue(90, '%')).toBe('90%');
    expect(formatChartUnitValue(15, 'Count')).toBe('15 sessions');
    expect(formatChartUnitValue(15, 'count')).toBe('15 sessions');
    expect(formatChartUnitValue(15, 'sessions')).toBe('15 sessions');
    expect(formatChartUnitValue(1, 'Count')).toBe('1 session');
    expect(formatChartUnitValue(1, 'sessions')).toBe('1 session');
    expect(formatChartUnitValue(45, 'min')).toBe('45 min');
    expect(formatChartUnitValue(45, 'minutes')).toBe('45 min');
    expect(formatChartUnitValue(12.34, 'minutes')).toBe('12.3 min');
    expect(formatChartUnitValue(7)).toBe('7');
    expect(formatChartUnitValue(3, 'breaks')).toBe('3 breaks');
  });
});
