import { describe, expect, it } from 'vitest';
import { draft, folder } from '../testing/fixtures';
import { explorerRows, folderPath, mergeFetched, uniqueName } from './library';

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
  const none = new Set<string>();

  it('takes over what was created and deleted elsewhere', () => {
    expect(mergeFetched([a, b], [a, b], [b, c], none)).toEqual([b, c]);
  });

  it('keeps what the user created or deleted while the request was running', () => {
    expect(mergeFetched([a], [a, b], [a], none)).toEqual([a, b]);
    expect(mergeFetched([a, b], [a], [a, b], none)).toEqual([a]);
  });

  it('keeps what the user moved while the request was running or just before', () => {
    const moved = draft('a', 'math');
    expect(mergeFetched([a, b], [moved, b], [a, b], none)).toEqual([moved, b]);
    expect(mergeFetched([moved, b], [moved, b], [a, b], new Set(['a']))).toEqual([moved, b]);
    expect(mergeFetched([moved, b], [moved, b], [b], new Set(['a']))).toEqual([b]);
  });

  it('takes over what was moved elsewhere', () => {
    const moved = draft('a', 'math');
    expect(mergeFetched([a, b], [a, b], [moved, b], none)).toEqual([moved, b]);
  });
});
