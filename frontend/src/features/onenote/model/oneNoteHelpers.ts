import { nanoid } from 'nanoid';
import { acceptUnknownExtensions } from '@/shared/lib/pickFiles';
import { zipEntries } from '@/shared/lib/readZip';

const MB = 1024 * 1024;

export const ONENOTE_LIMITS = {
  maxFileBytes: 150 * MB,
  maxUnpackedBytes: 250 * MB,
  maxSectionBytes: 100 * MB,
  maxZipEntries: 2_000,
  maxPathChars: 512,
  maxSections: 100,
  maxPagesTotal: 300,
  maxElementsPerPage: 8_000,
  maxDraftContentBytes: 12 * MB,
  workerStepTimeoutMs: 25_000,
} as const;

const SCALE = 1.15;
const PX_PER_INCH = 96;
export const HALF_INCH = (PX_PER_INCH / 2) * SCALE;
export const HIMETRIC = (PX_PER_INCH / 2540) * SCALE;
export const POINT = (PX_PER_INCH / 72) * SCALE;

export function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export function newElement() {
  return { id: nanoid(), author: 'user', createdAt: Date.now() } as const;
}

const INNKI_LIBRARY = 'innki/library.json';

export async function isOneNoteZip(file: Blob): Promise<boolean> {
  if (file.size > ONENOTE_LIMITS.maxFileBytes) return false;
  const paths: string[] = [];
  try {
    for (const { path } of zipEntries(new Uint8Array(await file.arrayBuffer()))) {
      paths.push(path.toLowerCase());
      if (paths.length > ONENOTE_LIMITS.maxZipEntries) return false;
    }
  } catch {
    return false;
  }
  const hasSections = paths.some((path) => path.endsWith('.one') || path.endsWith('.onetoc2'));
  return hasSections && !paths.includes(INNKI_LIBRARY);
}

const SOURCE_KINDS = ['one', 'onepkg', 'zip'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export const ONENOTE_ACCEPT = acceptUnknownExtensions(
  SOURCE_KINDS.map((kind) => `.${kind}`).join(','),
);

type NamedFile = Pick<File, 'name'>;

export function sourceKindOf({ name }: NamedFile): SourceKind | null {
  return SOURCE_KINDS.find((kind) => name.toLowerCase().endsWith(`.${kind}`)) ?? null;
}

export function isDirectOneNoteFile(file: NamedFile): boolean {
  const kind = sourceKindOf(file);
  return kind === 'one' || kind === 'onepkg';
}

export function isZipFile(file: NamedFile): boolean {
  return sourceKindOf(file) === 'zip';
}
