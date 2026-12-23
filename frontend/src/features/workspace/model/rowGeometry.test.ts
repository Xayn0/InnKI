import { describe, expect, it } from 'vitest';
import { draft, folder } from '../testing/fixtures';
import { explorerRows } from './library';
import { rowIndexAt, rowsBetween, subtreeSpan } from './rowGeometry';

/** Rows at 10-40, 40-70 and 70-100. */
const metrics = { top: 10, height: 30, count: 3 };

describe('rowIndexAt', () => {
  it('finds the row at a height, and none above or below the list', () => {
    expect(rowIndexAt(10, metrics)).toBe(0);
    expect(rowIndexAt(69, metrics)).toBe(1);
    expect(rowIndexAt(9, metrics)).toBeNull();
    expect(rowIndexAt(100, metrics)).toBeNull();
  });
});

describe('rowsBetween', () => {
  it('includes every row that is touched, in both directions', () => {
    expect(rowsBetween(39, 71, metrics)).toEqual({ first: 0, last: 2 });
    expect(rowsBetween(71, 45, metrics)).toEqual({ first: 1, last: 2 });
  });

  it('ends at the edges of the list', () => {
    expect(rowsBetween(-50, 500, metrics)).toEqual({ first: 0, last: 2 });
    expect(rowsBetween(120, 500, metrics)).toBeNull();
    expect(rowsBetween(0, 50, { ...metrics, count: 0 })).toBeNull();
  });
});

describe('subtreeSpan', () => {
  const rows = explorerRows(
    [folder('math'), folder('sets', 'math')],
    [draft('subsets', 'sets'), draft('sums', 'math'), draft('loose')],
    new Set(['math', 'sets']),
  );

  it('covers a folder with everything shown inside', () => {
    expect(subtreeSpan(rows, 'math')).toEqual({ first: 0, last: 3 });
    expect(subtreeSpan(rows, 'sets')).toEqual({ first: 1, last: 2 });
    expect(subtreeSpan(rows, 'loose')).toEqual({ first: 4, last: 4 });
    expect(subtreeSpan(rows, 'hidden')).toBeNull();
  });
});
