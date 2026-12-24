import { strFromU8, strToU8, Zip, ZipPassThrough, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { unpackEntry, zipEntries, ZipError } from './readZip';

const MB = 1024 * 1024;
/** In the directory: where the numbers of an entry are, after its signature. */
const DIRECTORY_ENTRY = 0x02014b50;
const [PACKED_SIZE, SIZE, OFFSET] = [20, 24, 42];

function entryOf(zip: Uint8Array, path: string) {
  const entry = [...zipEntries(zip)].find((candidate) => candidate.path === path);
  if (!entry) throw new Error(`There is no ${path}.`);
  return entry;
}

function forge(zip: Uint8Array, field: number, value: number): Uint8Array<ArrayBuffer> {
  const forged = new Uint8Array(zip);
  const view = new DataView(forged.buffer);
  for (let at = 0; at < forged.length - 4; at += 1) {
    if (view.getUint32(at, true) === DIRECTORY_ENTRY) view.setUint32(at + field, value, true);
  }
  return forged;
}

function problemOf(read: () => unknown): string {
  try {
    read();
  } catch (error) {
    if (error instanceof ZipError) return error.problem;
    throw error;
  }
  return 'none';
}

describe('zipEntries', () => {
  it('lists the files with their names and sizes', () => {
    const zip = zipSync({ 'Übung/1.txt': strToU8('one'), 'b.txt': strToU8('') });
    const entries = [...zipEntries(zip)].map(({ path, size }) => ({ path, size }));
    expect(entries).toEqual([
      { path: 'Übung/1.txt', size: 3 },
      { path: 'b.txt', size: 0 },
    ]);
  });

  it.each([
    ['a short text', strToU8('hello')],
    ['a long file that is no ZIP', new Uint8Array(MB)],
    ['a ZIP without its beginning', zipSync({ a: strToU8('a') }).subarray(20)],
  ])('calls %s damaged', (_, bytes) => {
    expect(problemOf(() => [...zipEntries(bytes)])).toBe('damaged');
  });
});

describe('unpackEntry', () => {
  it.each([0, 9] as const)('returns what was packed with level %s', (level) => {
    const text = 'Hello '.repeat(2000);
    const zip = zipSync({ first: strToU8('x'), text: strToU8(text) }, { level });
    expect(strFromU8(unpackEntry(zip, entryOf(zip, 'text'), MB))).toBe(text);
  });

  it('is not confused by a file with another ZIP inside, such as a PDF with an attachment', () => {
    const files = { pdf: zipSync({ a: strToU8('inner') }), last: strToU8('last') };
    const chunks: Uint8Array[] = [];
    const writer = new Zip((_, chunk) => chunks.push(chunk));
    for (const [name, bytes] of Object.entries(files)) {
      const entry = new ZipPassThrough(name);
      writer.add(entry);
      entry.push(bytes, true);
    }
    writer.end();
    const zip = new Uint8Array(chunks.flatMap((chunk) => [...chunk]));
    expect(unpackEntry(zip, entryOf(zip, 'pdf'), MB)).toEqual(files.pdf);
    expect(strFromU8(unpackEntry(zip, entryOf(zip, 'last'), MB))).toBe('last');
  });

  it('stops at the limit, even if the directory claims a small size', () => {
    const bomb = zipSync({ bomb: new Uint8Array(MB) });
    const liar = forge(bomb, SIZE, 16);
    expect(problemOf(() => unpackEntry(bomb, entryOf(bomb, 'bomb'), MB))).toBe('none');
    expect(problemOf(() => unpackEntry(bomb, entryOf(bomb, 'bomb'), MB - 1))).toBe('too-large');
    expect(problemOf(() => unpackEntry(liar, entryOf(liar, 'bomb'), MB - 1))).toBe('too-large');
  });

  it.each([
    ['is not where it should be', OFFSET, 5],
    ['is cut off', PACKED_SIZE, 5],
    ['is longer than the ZIP', PACKED_SIZE, 5000],
  ])('calls a file damaged that %s', (_, field, value) => {
    const zip = forge(zipSync({ a: strToU8('some text, some text, some text') }), field, value);
    expect(problemOf(() => unpackEntry(zip, entryOf(zip, 'a'), MB))).toBe('damaged');
  });

  it('reads the wide numbers of ZIP64', () => {
    // fflate writes no ZIP64 field, so this turns the second one of two others into it.
    const extra = { 2: new Uint8Array(3), 7: new Uint8Array(16) };
    const plain = zipSync({ text: [strToU8('wide'), { level: 0, extra }] });
    const zip = forge(forge(plain, SIZE, 0xffffffff), PACKED_SIZE, 0xffffffff);
    const view = new DataView(zip.buffer);
    const directory = view.getUint32(zip.length - 22 + 16, true);
    const field = directory + 46 + 'text'.length + 4 + 3;
    view.setUint16(field, 1, true);
    view.setBigUint64(field + 4, 4n, true);
    view.setBigUint64(field + 12, 4n, true);
    expect(strFromU8(unpackEntry(zip, entryOf(zip, 'text'), MB))).toBe('wide');
  });
});
