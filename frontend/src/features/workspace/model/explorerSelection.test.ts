import { describe, expect, it } from 'vitest';
import { draft, folder } from '../testing/fixtures';
import {
  addToSelection,
  closestRemainingId,
  followOpenDocument,
  isOneOfSeveral,
  NO_SELECTION,
  selectAll,
  selectOnly,
  selectRange,
  toggleSelected,
  type Selection,
} from './explorerSelection';
import { explorerRows } from './library';

const rows = explorerRows(
  [folder('algebra')],
  [draft('matrices', 'algebra'), draft('one'), draft('two')],
  new Set(['algebra']),
);
const ids = (selection: Selection) => [...selection.ids];

describe('selectRange', () => {
  it('runs from the anchor in both directions, across folders', () => {
    expect(ids(selectRange(rows, 'matrices', 'two'))).toEqual(['matrices', 'one', 'two']);
    expect(ids(selectRange(rows, 'one', 'algebra'))).toEqual(['algebra', 'matrices', 'one']);
  });

  it('keeps its anchor, so that the next range replaces it', () => {
    const range = selectRange(rows, 'one', 'algebra');
    expect(ids(selectRange(rows, range.anchorId, 'two'))).toEqual(['one', 'two']);
  });

  it('starts anew when the anchor is not visible', () => {
    expect(selectRange(rows, 'gone', 'one')).toEqual(selectOnly('one'));
    expect(selectRange(rows, null, 'one')).toEqual(selectOnly('one'));
  });
});

describe('toggleSelected', () => {
  it('adds, removes and moves the anchor', () => {
    const both = toggleSelected(selectOnly('one'), 'two');
    expect(ids(both)).toEqual(['one', 'two']);
    expect(toggleSelected(both, 'one')).toEqual({ ids: new Set(['two']), anchorId: 'one' });
  });
});

describe('selectAll and addToSelection', () => {
  it('covers every visible row', () => {
    expect(ids(selectAll(rows))).toEqual(['algebra', 'matrices', 'one', 'two']);
    expect(selectAll([])).toEqual(NO_SELECTION);
  });

  it('keeps what was selected before', () => {
    expect(ids(addToSelection(selectOnly('one'), selectOnly('two')))).toEqual(['one', 'two']);
  });
});

describe('isOneOfSeveral', () => {
  it('counts visible rows only', () => {
    const both = toggleSelected(selectOnly('one'), 'two');
    expect(isOneOfSeveral(rows, both, 'one')).toBe(true);
    expect(isOneOfSeveral(rows, both, 'matrices')).toBe(false);
    expect(isOneOfSeveral(rows, selectOnly('one'), 'one')).toBe(false);
    expect(isOneOfSeveral(rows, toggleSelected(selectOnly('one'), 'hidden'), 'one')).toBe(false);
  });
});

describe('closestRemainingId', () => {
  const without = (...gone: string[]) => rows.filter(({ item }) => !gone.includes(item.id));

  it('is the next row, or the one above at the end', () => {
    expect(closestRemainingId(rows, without('matrices', 'one'), 'matrices')).toBe('two');
    expect(closestRemainingId(rows, without('two', 'one'), 'two')).toBe('matrices');
  });

  it('is the row itself while it is there, and nothing in an empty list', () => {
    expect(closestRemainingId(rows, rows, 'one')).toBe('one');
    expect(closestRemainingId(rows, [], 'one')).toBeNull();
  });
});

describe('followOpenDocument', () => {
  it('moves along when another tab becomes active', () => {
    expect(followOpenDocument(selectOnly('one'), 'one', 'two')).toEqual(selectOnly('two'));
    expect(followOpenDocument(selectOnly('one'), 'one', null)).toEqual(NO_SELECTION);
  });

  it('leaves alone what was chosen on purpose', () => {
    const chosen = toggleSelected(selectOnly('one'), 'algebra');
    expect(followOpenDocument(chosen, 'one', 'two')).toBe(chosen);
    const other = selectOnly('algebra');
    expect(followOpenDocument(other, 'one', 'two')).toBe(other);
    expect(followOpenDocument(NO_SELECTION, null, 'two')).toBe(NO_SELECTION);
  });
});
