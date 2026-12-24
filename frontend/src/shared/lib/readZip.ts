/**
 * Reads ZIP files that come from somewhere else. Nothing is unpacked before it is asked for, and unpacking
 * stops at a limit, so that a small file cannot fill the memory, whatever it says about its size.
 *
 * fflate does the decompression, but its own readers do not fit: the one that streams looks for the next
 * file by a signature, which can also be somewhere inside a PDF, and the other one cannot stop.
 */
import { Inflate, strFromU8 } from 'fflate';

export type ZipProblem = 'damaged' | 'too-large';

export class ZipError extends Error {
  readonly problem: ZipProblem;

  constructor(problem: ZipProblem, options?: ErrorOptions) {
    super(`The ZIP file is ${problem}.`, options);
    this.name = 'ZipError';
    this.problem = problem;
  }
}

/** What the directory of a ZIP says about a file in it. */
export interface ZipEntry {
  path: string;
  /** How it is packed. */
  method: number;
  /** Unpacked. It may be a lie. */
  size: number;
  packedSize: number;
  /** Where the entry begins, with a header of its own. */
  offset: number;
}

const END_OF_DIRECTORY = 0x06054b50;
const END_OF_DIRECTORY_64 = 0x06064b50;
const LOCATOR_64 = 0x07064b50;
const DIRECTORY_ENTRY = 0x02014b50;
const FILE_HEADER = 0x04034b50;
const MAX_COMMENT_BYTES = 0xffff;
/** Bit 11 of the flags. Names are in an old code page without it. */
const UTF8_NAME = 0x800;

const STORED = 0;
const DEFLATED = 8;
/** Packed bytes at a time. Unpacked, they are a thousand times as many at most. */
const STEP_BYTES = 4096;

/** The files in the order of the directory, one by one, because there may be too many of them. */
export function* zipEntries(zip: Uint8Array): Generator<ZipEntry> {
  const view = viewOf(zip);
  let { count, at } = orDamaged(() => findDirectory(view));
  for (; count > 0; count -= 1) {
    const { entry, end } = orDamaged(() => readDirectoryEntry(zip, view, at));
    yield entry;
    at = end;
  }
}

/** Unpacks a file. Throws a ZipError as soon as it gets larger than `maxBytes`. */
export function unpackEntry(
  zip: Uint8Array,
  entry: ZipEntry,
  maxBytes: number,
): Uint8Array<ArrayBuffer> {
  if (entry.size > maxBytes) throw new ZipError('too-large');
  const packed = orDamaged(() => packedBytes(zip, entry));
  if (entry.method === DEFLATED) return orDamaged(() => inflate(packed, maxBytes));
  if (entry.method !== STORED) throw new ZipError('damaged');
  if (packed.byteLength > maxBytes) throw new ZipError('too-large');
  return new Uint8Array(packed);
}

function inflate(packed: Uint8Array, maxBytes: number): Uint8Array<ArrayBuffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const inflater = new Inflate((chunk) => {
    size += chunk.byteLength;
    if (size > maxBytes) throw new ZipError('too-large');
    chunks.push(chunk);
  });
  for (let at = 0; at < packed.byteLength; at += STEP_BYTES) {
    const end = at + STEP_BYTES;
    inflater.push(packed.subarray(at, end), end >= packed.byteLength);
  }

  const unpacked = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    unpacked.set(chunk, at);
    at += chunk.byteLength;
  }
  return unpacked;
}

function packedBytes(zip: Uint8Array, { offset, packedSize }: ZipEntry): Uint8Array {
  const view = viewOf(zip);
  requireSignature(view, offset, FILE_HEADER);
  const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
  const end = start + packedSize;
  if (end > zip.byteLength) throw new ZipError('damaged');
  return zip.subarray(start, end);
}

/** The end of a ZIP says where its directory is. Only a comment may follow. */
function findDirectory(view: DataView): { count: number; at: number } {
  let end = view.byteLength - 22;
  const earliest = end - MAX_COMMENT_BYTES;
  while (view.getUint32(end, true) !== END_OF_DIRECTORY) {
    end -= 1;
    if (end < earliest) throw new ZipError('damaged');
  }

  // Some programs write the wider numbers of ZIP64 even if nothing needs them.
  if (end >= 20 && view.getUint32(end - 20, true) === LOCATOR_64) {
    const wideEnd = readUint64(view, end - 12);
    requireSignature(view, wideEnd, END_OF_DIRECTORY_64);
    return { count: readUint64(view, wideEnd + 32), at: readUint64(view, wideEnd + 48) };
  }
  return { count: view.getUint16(end + 10, true), at: view.getUint32(end + 16, true) };
}

function readDirectoryEntry(
  zip: Uint8Array,
  view: DataView,
  at: number,
): { entry: ZipEntry; end: number } {
  requireSignature(view, at, DIRECTORY_ENTRY);
  const nameEnd = at + 46 + view.getUint16(at + 28, true);
  const isUtf8 = (view.getUint16(at + 8, true) & UTF8_NAME) !== 0;

  let wideAt: number | null = null;
  // With ZIP64, a number can be in the extra field instead. Those that are come in the order below.
  const readNumber = (field: number) => {
    const value = view.getUint32(at + field, true);
    if (value !== 0xffffffff) return value;
    wideAt ??= findWideNumbers(view, nameEnd);
    wideAt += 8;
    return readUint64(view, wideAt - 8);
  };
  const size = readNumber(24);
  const packedSize = readNumber(20);
  const offset = readNumber(42);

  return {
    entry: {
      path: strFromU8(zip.subarray(at + 46, nameEnd), !isUtf8),
      method: view.getUint16(at + 10, true),
      size,
      packedSize,
      offset,
    },
    end: nameEnd + view.getUint16(at + 30, true) + view.getUint16(at + 32, true),
  };
}

/** The extra field is a list of parts with an id and a length. The one of ZIP64 has the id 1. */
function findWideNumbers(view: DataView, extraStart: number): number {
  let at = extraStart;
  while (view.getUint16(at, true) !== 1) at += 4 + view.getUint16(at + 2, true);
  return at + 4;
}

function readUint64(view: DataView, at: number): number {
  return Number(view.getBigUint64(at, true));
}

function requireSignature(view: DataView, at: number, signature: number): void {
  if (view.getUint32(at, true) !== signature) throw new ZipError('damaged');
}

function viewOf({ buffer, byteOffset, byteLength }: Uint8Array): DataView {
  return new DataView(buffer, byteOffset, byteLength);
}

/** A file that is cut off, or numbers that lead out of it, cause errors of all kinds. */
function orDamaged<T>(read: () => T): T {
  try {
    return read();
  } catch (cause) {
    throw cause instanceof ZipError ? cause : new ZipError('damaged', { cause });
  }
}
