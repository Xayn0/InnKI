/**
 * The ZIP around an archive from outside. Its directory is checked before anything is unpacked, and what
 * is unpacked is counted, because the directory may lie about sizes.
 */
import { unpackEntry, zipEntries, ZipError, type ZipEntry } from '@/shared/lib/readZip';
import type { ArchiveLimits } from './limits';

const TOO_LARGE = 'This file is too large to open.';

/** `message` is written for users and can be shown as is. */
export class ArchiveError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ArchiveError';
  }
}

/** Refuses paths that lead out of the archive or are not the same everywhere. */
export function isSafeArchivePath(path: string, { maxPathChars }: ArchiveLimits): boolean {
  return (
    path.length > 0 &&
    path.length <= maxPathChars &&
    // oxlint-disable-next-line no-control-regex
    !/[\u0000-\u001f\u007f\\]|^\/|^[a-z]:/i.test(path) &&
    !path.split('/').some((part) => part === '..' || part === '.')
  );
}

export class SafeZip {
  private readonly bytes: Uint8Array;
  private readonly entries: ReadonlyMap<string, ZipEntry>;
  private bytesLeft: number;

  private constructor(
    bytes: Uint8Array,
    entries: ReadonlyMap<string, ZipEntry>,
    { maxUnpackedBytes }: ArchiveLimits,
  ) {
    this.bytes = bytes;
    this.entries = entries;
    this.bytesLeft = maxUnpackedBytes;
  }

  static async open(file: Blob, limits: ArchiveLimits): Promise<SafeZip> {
    if (file.size > limits.maxPackedBytes) throw new ArchiveError(TOO_LARGE);
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      return new SafeZip(bytes, checkedEntries(bytes, limits), limits);
    } catch (cause) {
      if (cause instanceof ArchiveError) throw cause;
      throw new ArchiveError('This file is not a valid InnKI file.', { cause });
    }
  }

  /** Unpacks a file. Null if there is none with this path. */
  read(path: string, maxBytes: number): Uint8Array<ArrayBuffer> | null {
    const entry = this.entries.get(path);
    if (!entry) return null;
    try {
      const unpacked = unpackEntry(this.bytes, entry, Math.min(maxBytes, this.bytesLeft));
      this.bytesLeft -= unpacked.byteLength;
      return unpacked;
    } catch (cause) {
      const isTooLarge = cause instanceof ZipError && cause.problem === 'too-large';
      const message = isTooLarge ? TOO_LARGE : 'This file is damaged and cannot be opened.';
      throw new ArchiveError(message, { cause });
    }
  }
}

function checkedEntries(bytes: Uint8Array, limits: ArchiveLimits): Map<string, ZipEntry> {
  const entries = new Map<string, ZipEntry>();
  let count = 0;
  let unpackedBytes = 0;
  for (const entry of zipEntries(bytes)) {
    count += 1;
    if (count > limits.maxEntries) {
      throw new ArchiveError('This file has too many items to open.');
    }
    if (!isSafeArchivePath(entry.path, limits)) {
      throw new ArchiveError('This file contains an invalid path and cannot be opened.');
    }
    unpackedBytes += entry.size;
    if (unpackedBytes > limits.maxUnpackedBytes) throw new ArchiveError(TOO_LARGE);
    entries.set(entry.path, entry);
  }
  return entries;
}
