/** Gives access to the sections of a file, whether it is a single one, a package or a ZIP. */
import { unpackEntry, zipEntries, type ZipEntry } from '@/shared/lib/readZip';
import { ONENOTE_LIMITS } from '../model/limits';
import type { SourceKind } from '../model/sourceKind';
import { parserErrorText, type OneNoteParser } from './parser';

export interface NotebookFile {
  path: string;
  data: Uint8Array;
}

export interface Notebook {
  sectionPaths: string[];
  /** The files that tell the order of the sections. */
  tocs: NotebookFile[];
  /** Unpacks a section. Works once for each of them, and throws if it is damaged or too large. */
  read(path: string): Uint8Array;
}

/** Throws an error whose message is written for users. */
export function openNotebook(
  parser: OneNoteParser,
  kind: SourceKind,
  fileName: string,
  bytes: Uint8Array,
): Notebook {
  switch (kind) {
    case 'one':
      return { sectionPaths: [fileName], tocs: [], read: () => bytes };
    case 'onepkg':
      return openPackage(parser, bytes);
    case 'zip':
      return openZip(bytes);
  }
}

/** The parser has already unpacked everything and checked paths and sizes. */
function openPackage(parser: OneNoteParser, bytes: Uint8Array): Notebook {
  const files = unpackPackage(parser, bytes);
  const { entries } = JSON.parse(files.manifest_json()) as { entries: Array<{ path: string }> };
  const paths = entries.map(({ path }) => path);
  const read = (path: string) => files.take_entry(paths.indexOf(path));
  return {
    sectionPaths: paths.filter(isSection),
    tocs: paths.filter(isToc).map((path) => ({ path, data: read(path) })),
    read,
  };
}

function unpackPackage(parser: OneNoteParser, bytes: Uint8Array) {
  try {
    return parser.unpack_onepkg(bytes);
  } catch (cause) {
    throw new Error(parserErrorText(cause), { cause });
  }
}

export function openZip(bytes: Uint8Array): Notebook {
  const entries = listNotebookFiles(bytes);
  const paths = [...entries.keys()];
  const sectionPaths = paths.filter(isSection);
  if (sectionPaths.length === 0) {
    throw new Error('No OneNote sections (.one) were found in this ZIP archive.');
  }

  let bytesLeft: number = ONENOTE_LIMITS.maxUnpackedBytes;
  const read = (path: string) => {
    const entry = entries.get(path);
    if (!entry) throw new Error(`The ZIP has no ${path}.`);
    const data = unpackEntry(bytes, entry, Math.min(ONENOTE_LIMITS.maxSectionBytes, bytesLeft));
    bytesLeft -= data.byteLength;
    return data;
  };
  const tocs = paths.filter(isToc).flatMap((path) => {
    try {
      return [{ path, data: read(path) }];
    } catch {
      // Without it, the sections are in alphabetical order.
      return [];
    }
  });
  return { sectionPaths, tocs, read };
}

/** The sections and tables of contents in a ZIP, by their paths with slashes. */
function listNotebookFiles(bytes: Uint8Array): Map<string, ZipEntry> {
  const files = new Map<string, ZipEntry>();
  let count = 0;
  let size = 0;
  for (const entry of zipEntries(bytes)) {
    count += 1;
    if (count > ONENOTE_LIMITS.maxZipEntries) {
      throw new Error('This ZIP file contains too many entries.');
    }
    if (!isSection(entry.path) && !isToc(entry.path)) continue;
    size += entry.size;
    if (size > ONENOTE_LIMITS.maxUnpackedBytes) {
      throw new Error('This ZIP file is too large to unpack safely.');
    }
    files.set(normalizePath(entry.path), entry);
  }
  return files;
}

/** Throws if the path leads out of the notebook. */
export function normalizePath(path: string): string {
  const parts = path.split(/[\\/]/).filter((part) => part !== '' && part !== '.');
  const isUnsafe =
    path.length > ONENOTE_LIMITS.maxPathChars ||
    // oxlint-disable-next-line no-control-regex
    /[\u0000-\u001f\u007f]|^[a-z]:/i.test(path) ||
    parts.includes('..');
  if (isUnsafe) throw new Error('This ZIP file contains an unsafe file path.');
  return parts.join('/');
}

function isSection(path: string): boolean {
  return path.toLowerCase().endsWith('.one');
}

function isToc(path: string): boolean {
  return path.toLowerCase().endsWith('.onetoc2');
}
