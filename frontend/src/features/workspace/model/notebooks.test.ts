import { describe, expect, it } from 'vitest';
import { draft, folder } from '../testing/fixtures';
import { documentsIn, listNotebooks, LOOSE_NOTES, notebookOf, notebookRows } from './notebooks';

const folders = [folder('math'), folder('sheets', 'math'), folder('old', 'sheets'), folder('code')];
const documents = [
  draft('sets', 'math'),
  draft('sheet 1', 'old'),
  draft('graphs', 'code'),
  draft('scribble'),
];

describe('notebookOf', () => {
  it('is the folder at the top', () => {
    expect(notebookOf(folders, 'old')).toBe('math');
    expect(notebookOf(folders, 'code')).toBe('code');
    expect(notebookOf(folders, null)).toBe(LOOSE_NOTES);
  });

  it('comes to an end when folders lie in a circle', () => {
    const circle = [folder('a', 'b'), folder('b', 'a')];
    expect(['a', 'b']).toContain(notebookOf(circle, 'a'));
  });
});

it('finds the documents of a notebook, however deep they are', () => {
  const titles = (id: string) => documentsIn(id, folders, documents).map(({ title }) => title);
  expect(titles('math')).toEqual(['sets', 'sheet 1']);
  expect(titles(LOOSE_NOTES)).toEqual(['scribble']);
});

describe('notebookRows', () => {
  const rows = (id: string) =>
    notebookRows(id, folders, documents, new Set(['sheets'])).map(({ item, level }) => [
      item.name,
      level,
    ]);

  it('shows what is in the notebook, and not the notebook itself', () => {
    expect(rows('math')).toEqual([
      ['sheets', 1],
      ['old', 2],
      ['sets', 1],
    ]);
  });

  it('does not show the notebooks among the loose notes', () => {
    expect(rows(LOOSE_NOTES)).toEqual([['scribble', 1]]);
  });
});

describe('listNotebooks', () => {
  it('has the latest work first, and the loose notes last', () => {
    const edited = { ...draft('trees', 'code'), updatedAt: '2026-05-05T00:00:00.000Z' };
    const loose = { ...draft('today'), updatedAt: '2026-06-06T00:00:00.000Z' };
    const notebooks = listNotebooks(folders, [...documents, edited, loose]);
    expect(notebooks.map(({ id, documentCount }) => [id, documentCount])).toEqual([
      ['code', 2],
      ['math', 2],
      [LOOSE_NOTES, 2],
    ]);
    expect(notebooks[0]?.updatedAt).toBe(edited.updatedAt);
  });

  it('leaves out the loose notes when there are none', () => {
    expect(listNotebooks([folder('math')], [])).toMatchObject([{ id: 'math', documentCount: 0 }]);
    expect(listNotebooks([], [])).toEqual([]);
  });
});
