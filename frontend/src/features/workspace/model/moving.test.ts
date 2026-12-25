import { describe, expect, it } from 'vitest';
import { draft, folder } from '../testing/fixtures';
import { explorerRows, type LibraryItem } from './library';
import { checkMove, describeItems, dropFolderId, listNames, topmostItems } from './moving';

/** math > sets > subsets, math > sums, code, loose */
const folders = [folder('math'), folder('sets', 'math'), folder('code')];
const documents = [draft('subsets', 'sets'), draft('sums', 'math'), draft('loose')];
const rows = explorerRows(folders, documents, new Set(['math', 'sets']));

function items(...ids: string[]): LibraryItem[] {
  return rows.map(({ item }) => item).filter(({ id }) => ids.includes(id));
}
const check = (ids: string[], folderId: string | null) =>
  checkMove(items(...ids), folderId, folders);
const allowed = (...ids: string[]) => ({ type: 'allowed', items: items(...ids) });
const intoItself = { type: 'blocked', reason: 'into-itself' };
const alreadyThere = { type: 'blocked', reason: 'already-there' };

describe('topmostItems', () => {
  it('moves a folder and what is inside it as one thing, at any depth', () => {
    expect(topmostItems(items('math', 'subsets', 'loose'), folders)).toEqual(
      items('math', 'loose'),
    );
  });

  it('keeps siblings apart', () => {
    expect(topmostItems(items('sets', 'sums'), folders)).toEqual(items('sets', 'sums'));
  });
});

describe('checkMove', () => {
  it('moves items from different folders to one, or to the top level', () => {
    expect(check(['subsets', 'loose'], 'code')).toEqual(allowed('subsets', 'loose'));
    expect(check(['subsets', 'sums'], null)).toEqual(allowed('subsets', 'sums'));
  });

  it('refuses a folder into itself or a folder below it', () => {
    expect(check(['math'], 'math')).toEqual(intoItself);
    expect(check(['math'], 'sets')).toEqual(intoItself);
    expect(check(['loose', 'math'], 'sets')).toEqual(intoItself);
  });

  it('refuses the place where everything already is', () => {
    expect(check(['loose', 'code'], null)).toEqual(alreadyThere);
    expect(check(['sums'], 'math')).toEqual(alreadyThere);
  });

  it('leaves out only what is already there', () => {
    expect(check(['sums', 'loose'], 'math')).toEqual(allowed('loose'));
  });

  it('ends even where folders lie in a circle', () => {
    const circle = [folder('a', 'b'), folder('b', 'a')];
    expect(checkMove(items('loose'), 'a', circle)).toEqual(allowed('loose'));
  });

  it('does not take a document out of the folder that moves with it', () => {
    expect(check(['sets', 'subsets'], 'code')).toEqual(allowed('sets'));
  });
});

describe('dropFolderId', () => {
  it('goes into folders, beside documents, and otherwise to the first level', () => {
    const row = (id: string) => rows.find(({ item }) => item.id === id) ?? null;
    expect(dropFolderId(row('code'), null)).toBe('code');
    expect(dropFolderId(row('subsets'), null)).toBe('sets');
    expect(dropFolderId(row('loose'), null)).toBeNull();
    expect(dropFolderId(null, null)).toBeNull();
    expect(dropFolderId(null, 'notebook')).toBe('notebook');
  });
});

describe('messages', () => {
  it('name one item and count several', () => {
    expect(describeItems(items('loose'))).toBe('“loose”');
    expect(describeItems(items('loose', 'code'))).toBe('2 items');
  });

  it('list a few names', () => {
    expect(listNames(items('code'))).toBe('“code”');
    expect(listNames(items('code', 'loose'))).toBe('“code” and “loose”');
    expect(listNames(items('code', 'math', 'loose'))).toBe('“code”, “math” and “loose”');
    expect(listNames(items('code', 'math', 'loose', 'sums'))).toBe('“code”, “math” and 2 more');
  });
});
