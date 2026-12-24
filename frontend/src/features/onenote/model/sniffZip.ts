/**
 * Safe inspection and streaming extraction for OneNote for the Web `.zip` exports.
 *
 * Uses fflate's directory filter without inflating to detect whether a `.zip` contains OneNote
 * files (`.one` / `.onetoc2`) versus an InnKI backup archive (`innki/library.json`), then unpacks
 * requested entries in small slices while enforcing byte and entry limits.
 */
import { Unzip, UnzipInflate, UnzipPassThrough, unzipSync } from 'fflate';
import { ONENOTE_LIMITS } from './limits';

const STREAM_SLICE_BYTES = 4096;

export interface ZipEntryInfo {
  name: string;
  originalSize: number;
}

export class OneNoteZipError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'OneNoteZipError';
  }
}

/**
 * Peeks at a `.zip` file's central directory without inflating. Returns true when it looks like a
 * OneNote export (has `.one` or `.onetoc2` entries and is not an InnKI `.innki`/backup archive).
 */
export async function isOneNoteZip(file: Blob): Promise<boolean> {
  if (file.size === 0 || file.size > ONENOTE_LIMITS.maxFileBytes) return false;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let hasOneNote = false;
    let isInnki = false;
    let count = 0;
    unzipSync(bytes, {
      filter: (info) => {
        count += 1;
        if (count > ONENOTE_LIMITS.maxZipEntries) {
          throw new Error('too many entries');
        }
        const lower = info.name.toLowerCase();
        if (lower === 'innki/library.json') isInnki = true;
        if (lower.endsWith('.one') || lower.endsWith('.onetoc2')) hasOneNote = true;
        return false;
      },
    });
    return hasOneNote && !isInnki;
  } catch {
    return false;
  }
}

/** Rejects traversal, absolute paths, drive letters, and control characters. */
export function normalizeZipPath(raw: string): string | null {
  if (raw.length === 0 || raw.length > ONENOTE_LIMITS.maxPathChars) return null;
  // oxlint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
  if (/^[a-zA-Z]:/.test(raw)) return null;
  const parts: string[] = [];
  for (const part of raw.split(/[\\/]/)) {
    if (part === '' || part === '.') continue;
    if (part === '..') return null;
    parts.push(part);
  }
  return parts.length > 0 ? parts.join('/') : null;
}

/** Lists all `.one` and `.onetoc2` entries in a ZIP without inflating anything. */
export function listOneNoteZipEntries(archive: Uint8Array): Map<string, ZipEntryInfo> {
  const entries = new Map<string, ZipEntryInfo>();
  let totalDeclared = 0;
  let count = 0;

  try {
    unzipSync(archive, {
      filter: (info) => {
        count += 1;
        if (count > ONENOTE_LIMITS.maxZipEntries) {
          throw new OneNoteZipError('This ZIP file contains too many entries.');
        }
        if (info.name.endsWith('/')) return false;
        const lower = info.name.toLowerCase();
        if (!lower.endsWith('.one') && !lower.endsWith('.onetoc2')) return false;
        const normalized = normalizeZipPath(info.name);
        if (!normalized) {
          throw new OneNoteZipError('This ZIP file contains an unsafe file path.');
        }
        totalDeclared += info.originalSize;
        if (totalDeclared > ONENOTE_LIMITS.maxUnpackedBytes) {
          throw new OneNoteZipError('This ZIP file is too large to unpack safely.');
        }
        entries.set(normalized, { name: info.name, originalSize: info.originalSize });
        return false;
      },
    });
  } catch (error) {
    if (error instanceof OneNoteZipError) throw error;
    throw new OneNoteZipError('This file is not a valid ZIP archive.', { cause: error });
  }

  return entries;
}

/**
 * Streams a single entry out of a ZIP archive while enforcing both per-entry and remaining total
 * byte budgets against actual decompressed bytes (stopping zip bombs that lie in their header).
 */
export function extractZipEntry(
  archive: Uint8Array,
  rawName: string,
  maxBytes: number,
): Uint8Array {
  const chunks: Uint8Array[] = [];
  let entryBytes = 0;
  let found = false;
  let finished = false;
  let failure: unknown = null;

  const unzipper = new Unzip((file) => {
    if (failure || found || file.name !== rawName) return;
    found = true;
    file.ondata = (error, chunk, isFinal) => {
      if (failure) return;
      if (error) {
        failure = new OneNoteZipError('A section inside this ZIP is damaged.', { cause: error });
        return;
      }
      entryBytes += chunk.byteLength;
      if (entryBytes > maxBytes) {
        failure = new OneNoteZipError('A section inside this ZIP exceeds the size limit.');
        throw failure;
      }
      if (chunk.byteLength > 0) chunks.push(chunk);
      if (isFinal) finished = true;
    };
    file.start();
  });
  unzipper.register(UnzipPassThrough);
  unzipper.register(UnzipInflate);

  try {
    for (let offset = 0; offset < archive.byteLength; offset += STREAM_SLICE_BYTES) {
      if (failure || finished) break;
      const end = Math.min(offset + STREAM_SLICE_BYTES, archive.byteLength);
      unzipper.push(archive.subarray(offset, end), end >= archive.byteLength);
    }
  } catch (error) {
    if (!failure) {
      failure =
        error instanceof OneNoteZipError
          ? error
          : new OneNoteZipError('This ZIP file is damaged.', { cause: error });
    }
  }

  if (failure) throw failure;
  if (!found || !finished) throw new OneNoteZipError('This ZIP file is damaged.');

  const result = new Uint8Array(entryBytes);
  let cursor = 0;
  for (const chunk of chunks) {
    result.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return result;
}
