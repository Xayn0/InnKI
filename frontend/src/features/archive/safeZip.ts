/**
 * Safe ZIP reader for untrusted .innki and .zip archives.
 *
 * First scans the ZIP directory without inflating a single byte to enforce entry count, path safety
 * and declared sizes. Then streams requested entries in small slices through synchronous fflate
 * decoders while counting actual decompressed bytes, so even a zip bomb whose header lies about its
 * uncompressed size aborts before exhausting memory.
 */
import { strFromU8, Unzip, UnzipInflate, UnzipPassThrough, unzipSync } from 'fflate';
import { ARCHIVE_LIMITS, type ArchiveLimits } from './limits';

/** Feed compressed data in small slices so one inflate step cannot produce huge output. */
const STREAM_SLICE_BYTES = 4096;

const DIRECTORY_ENTRY = 0x02014b50;
const END_OF_DIRECTORY = 0x06054b50;
const END_OF_DIRECTORY_BYTES = 22;
/** Bit 11 of the flags: the name is UTF-8. */
const UTF8_NAME = 0x800;

/** `message` is written for users and can be shown as is. */
export class ArchiveError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ArchiveError';
  }
}

interface EntryInfo {
  name: string;
  size: number;
  originalSize: number;
  /** Where the entry begins. Looking for it from the start of a large file each time would take minutes. */
  offset: number;
}

/** Rejects traversal, absolute paths, drive letters, backslashes and control characters. */
export function isSafeArchivePath(
  path: string,
  maxLength: number = ARCHIVE_LIMITS.maxPathChars,
): boolean {
  if (path.length === 0 || path.length > maxLength) return false;
  // oxlint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(path)) return false;
  if (path.startsWith('/') || /^[a-zA-Z]:/.test(path)) return false;
  const segments = path.split('/');
  return !segments.some((segment) => segment === '..' || segment === '.');
}

export class SafeZip {
  private readonly archive: Uint8Array;
  private readonly entries: ReadonlyMap<string, EntryInfo>;
  private readonly limits: ArchiveLimits;
  private unpackedSoFar = 0;

  private constructor(
    archive: Uint8Array,
    entries: ReadonlyMap<string, EntryInfo>,
    limits: ArchiveLimits,
  ) {
    this.archive = archive;
    this.entries = entries;
    this.limits = limits;
  }

  /** Inspects a Blob and validates its packed size, central directory, entry count and paths. */
  static async open(file: Blob, limits: ArchiveLimits = ARCHIVE_LIMITS): Promise<SafeZip> {
    if (file.size > limits.maxPackedBytes) {
      throw new ArchiveError('This file is too large to open.');
    }
    const archive = new Uint8Array(await file.arrayBuffer());
    if (archive.byteLength > limits.maxPackedBytes) {
      throw new ArchiveError('This file is too large to open.');
    }
    const entries = inspectDirectory(archive, limits);
    return new SafeZip(archive, entries, limits);
  }

  has(path: string): boolean {
    return this.entries.has(path);
  }

  /**
   * Unpacks one entry while enforcing both its per-entry byte limit and the archive's cumulative
   * unpacked byte budget.
   */
  readEntry(path: string, maxBytes: number): Uint8Array<ArrayBuffer> {
    if (!isSafeArchivePath(path, this.limits.maxPathChars)) {
      throw new ArchiveError('This file contains an invalid path and cannot be opened.');
    }
    const info = this.entries.get(path);
    if (!info) throw new ArchiveError(`This file is missing required data (${path}).`);
    if (
      info.originalSize > maxBytes ||
      this.unpackedSoFar + info.originalSize > this.limits.maxUnpackedBytes
    ) {
      throw new ArchiveError('This file is too large to open.');
    }

    const chunks: Uint8Array[] = [];
    let entryBytes = 0;
    let found = false;
    let finished = false;
    let failure: unknown = null;

    const remainingBudget = Math.min(maxBytes, this.limits.maxUnpackedBytes - this.unpackedSoFar);
    const unzipper = new Unzip((file) => {
      if (failure || found || file.name !== path) return;
      found = true;
      file.ondata = (error, chunk, isFinal) => {
        if (failure) return;
        if (error) {
          failure = new ArchiveError('This file is damaged and cannot be opened.', {
            cause: error,
          });
          return;
        }
        entryBytes += chunk.byteLength;
        if (entryBytes > remainingBudget) {
          failure = new ArchiveError('This file is too large to open.');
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
      for (
        let offset = info.offset;
        offset < this.archive.byteLength;
        offset += STREAM_SLICE_BYTES
      ) {
        if (failure || finished) break;
        const end = Math.min(offset + STREAM_SLICE_BYTES, this.archive.byteLength);
        const slice = this.archive.subarray(offset, end);
        unzipper.push(slice, end >= this.archive.byteLength);
      }
    } catch (error) {
      if (!failure) {
        failure =
          error instanceof ArchiveError
            ? error
            : new ArchiveError('This file is damaged and cannot be opened.', { cause: error });
      }
    }

    if (failure) throw failure;
    if (!found || !finished) {
      throw new ArchiveError('This file is damaged and cannot be opened.');
    }

    this.unpackedSoFar += entryBytes;
    const result = new Uint8Array(new ArrayBuffer(entryBytes));
    let cursor = 0;
    for (const chunk of chunks) {
      result.set(chunk, cursor);
      cursor += chunk.byteLength;
    }
    return result;
  }
}

/** Reads only ZIP directory headers (filter always returns false, so nothing is inflated). */
function inspectDirectory(archive: Uint8Array, limits: ArchiveLimits): Map<string, EntryInfo> {
  const entries = new Map<string, EntryInfo>();
  const offsets = readOffsets(archive);
  let totalDeclared = 0;
  let count = 0;

  try {
    unzipSync(archive, {
      filter: (info) => {
        count += 1;
        if (count > limits.maxEntries) {
          throw new ArchiveError('This file has too many items to open.');
        }
        if (!isSafeArchivePath(info.name, limits.maxPathChars)) {
          throw new ArchiveError('This file contains an invalid path and cannot be opened.');
        }
        // Directory placeholders end in "/"; skip them from the readable map.
        if (info.name.endsWith('/')) return false;
        totalDeclared += info.originalSize;
        if (totalDeclared > limits.maxUnpackedBytes) {
          throw new ArchiveError('This file is too large to open.');
        }
        entries.set(info.name, {
          name: info.name,
          size: info.size,
          originalSize: info.originalSize,
          offset: offsets.get(info.name) ?? 0,
        });
        return false;
      },
    });
  } catch (error) {
    if (error instanceof ArchiveError) throw error;
    throw new ArchiveError('This file is not a valid InnKI file.', { cause: error });
  }

  return entries;
}

/** Where each entry begins, from the directory at the end of the ZIP. fflate does not tell. */
function readOffsets(archive: Uint8Array): Map<string, number> {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const offsets = new Map<string, number>();
  let end = archive.byteLength - END_OF_DIRECTORY_BYTES;
  while (end >= 0 && view.getUint32(end, true) !== END_OF_DIRECTORY) end -= 1;
  if (end < 0) return offsets;

  let at = view.getUint32(end + 16, true);
  while (at + 46 <= end && view.getUint32(at, true) === DIRECTORY_ENTRY) {
    const isLatin = (view.getUint16(at + 8, true) & UTF8_NAME) === 0;
    const nameEnd = at + 46 + view.getUint16(at + 28, true);
    const name = strFromU8(archive.subarray(at + 46, nameEnd), isLatin);
    offsets.set(name, view.getUint32(at + 42, true));
    at = nameEnd + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return offsets;
}
