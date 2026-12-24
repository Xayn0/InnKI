import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  extractZipEntry,
  isOneNoteZip,
  listOneNoteZipEntries,
  normalizeZipPath,
  OneNoteZipError,
} from './sniffZip';

function makeZipBlob(entries: Record<string, Uint8Array>): Blob {
  const bytes = zipSync(entries);
  return new Blob(
    [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
    {
      type: 'application/zip',
    },
  );
}

describe('OneNote ZIP sniffing and safe extraction', () => {
  it('identifies a OneNote web export ZIP', async () => {
    const zip = makeZipBlob({
      'My Notebook/Open Notebook.onetoc2': new Uint8Array([1, 2, 3]),
      'My Notebook/Section 1.one': new Uint8Array([4, 5, 6]),
    });
    expect(await isOneNoteZip(zip)).toBe(true);
  });

  it('does not hijack InnKI download archives', async () => {
    const zip = makeZipBlob({
      'innki/library.json': strToU8('{"format":"innki"}'),
      'notes/something.one': new Uint8Array([1, 2, 3]),
    });
    expect(await isOneNoteZip(zip)).toBe(false);
  });

  it('rejects non-ZIP or unrelated ZIP files', async () => {
    expect(await isOneNoteZip(new Blob(['hello']))).toBe(false);
    expect(await isOneNoteZip(makeZipBlob({ 'readme.txt': strToU8('hi') }))).toBe(false);
  });

  it('rejects path traversal in ZIP entries', () => {
    expect(normalizeZipPath('../escape.one')).toBeNull();
    expect(normalizeZipPath('C:/evil.one')).toBeNull();
    expect(normalizeZipPath('Notebook/Section.one')).toBe('Notebook/Section.one');
    expect(normalizeZipPath('Notebook\\Group\\Sec.one')).toBe('Notebook/Group/Sec.one');
  });

  it('streams entries and enforces actual decompressed byte limit', () => {
    const big = new Uint8Array(50_000).fill(65);
    const archive = zipSync({ 'Notebook/Sec.one': big });
    const entries = listOneNoteZipEntries(archive);
    expect([...entries.keys()]).toEqual(['Notebook/Sec.one']);

    const extracted = extractZipEntry(archive, 'Notebook/Sec.one', 60_000);
    expect(extracted.byteLength).toBe(50_000);

    expect(() => extractZipEntry(archive, 'Notebook/Sec.one', 10_000)).toThrow(OneNoteZipError);
  });
});
