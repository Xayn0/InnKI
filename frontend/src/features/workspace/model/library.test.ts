import { describe, expect, it } from 'vitest';
import { draft, folder } from '../testing/fixtures';
import { explorerRows, folderPath, folderSubtree, mergeFetched, uniqueName } from './library';

const folders = [folder('math'), folder('sets', 'math'), folder('code')];

describe('explorerRows', () => {
  const documents = [
    draft('untitled-10', null, 'Untitled 10'),
    draft('untitled-2', null, 'Untitled 2'),
    draft('subsets', 'sets'),
  ];
  const outline = (expanded: string[]) =>
    explorerRows(folders, documents, new Set(expanded)).map(
      ({ item, level }) => '  '.repeat(level - 1) + item.name,
    );

  it('lists folders first and counts numbers naturally', () => {
    expect(outline([])).toEqual(['code', 'math', 'Untitled 2', 'Untitled 10']);
  });

  it('shows the content of expanded folders only', () => {
    expect(outline(['math', 'sets'])).toEqual([
      'code',
      'math',
      '  sets',
      '    subsets',
      'Untitled 2',
      'Untitled 10',
    ]);
    expect(outline(['sets'])).not.toContain('subsets');
  });

  it('describes the position among siblings', () => {
    const math = explorerRows(folders, documents, new Set()).find(({ item }) => item.id === 'math');
    expect(math).toMatchObject({ position: 2, siblingCount: 4, expanded: false });
  });
});

describe('folderSubtree', () => {
  it('contains the folder and its descendants', () => {
    expect(folderSubtree(folders, 'math')).toEqual(new Set(['math', 'sets']));
  });
});

describe('folderPath', () => {
  it('lists names from the top down', () => {
    expect(folderPath(folders, 'sets')).toEqual(['math', 'sets']);
    expect(folderPath(folders, null)).toEqual([]);
  });
});

describe('uniqueName', () => {
  it('appends the first free number', () => {
    expect(uniqueName('Untitled', [])).toBe('Untitled');
    expect(uniqueName('Untitled', ['Untitled', 'Untitled 3'])).toBe('Untitled 2');
    expect(uniqueName('Untitled', ['Untitled', 'Untitled 2'])).toBe('Untitled 3');
  });
});

describe('mergeFetched', () => {
  const [a, b, c] = [draft('a'), draft('b'), draft('c')];

  it('takes over what was created and deleted elsewhere', () => {
    expect(mergeFetched([a, b], [a, b], [b, c])).toEqual([b, c]);
  });

  it('keeps what the user created or deleted while the request was running', () => {
    expect(mergeFetched([a], [a, b], [a])).toEqual([a, b]);
    expect(mergeFetched([a, b], [a], [a, b])).toEqual([a]);
  });
});
