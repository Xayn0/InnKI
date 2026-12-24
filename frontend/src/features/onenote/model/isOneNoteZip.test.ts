import { zipSync } from 'fflate';
import { expect, it } from 'vitest';
import { isOneNoteZip } from './isOneNoteZip';
import { ONENOTE_LIMITS } from './limits';

function zipOf(...paths: string[]): Blob {
  const files = Object.fromEntries(paths.map((path) => [path, new Uint8Array(1)]));
  return new Blob([new Uint8Array(zipSync(files))]);
}

it.each([
  ['a notebook from the web', ['My Notebook/Section.one'], true],
  ['only a table of contents', ['My Notebook/Open Notebook.onetoc2'], true],
  ['one of our downloads', ['innki/library.json', 'notes/something.one'], false],
  ['other files', ['readme.txt'], false],
  [
    'far too many files',
    ['a.one', ...Array.from({ length: ONENOTE_LIMITS.maxZipEntries }, (_, index) => `${index}`)],
    false,
  ],
])('looks into a ZIP with %s', async (_, paths, expected) => {
  expect(await isOneNoteZip(zipOf(...paths))).toBe(expected);
});

it('does not take a file for a ZIP that is none', async () => {
  expect(await isOneNoteZip(new Blob(['hello']))).toBe(false);
  expect(await isOneNoteZip(new Blob([]))).toBe(false);
});
