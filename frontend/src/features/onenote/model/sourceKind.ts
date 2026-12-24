/** Which files can be imported, by their extension. */
import { acceptUnknownExtensions } from '@/shared/lib/pickFiles';

/** A section, a notebook from OneNote for Windows, and a notebook from OneNote on the web. */
const SOURCE_KINDS = ['one', 'onepkg', 'zip'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** For the file picker. */
export const ONENOTE_ACCEPT = acceptUnknownExtensions(
  SOURCE_KINDS.map((kind) => `.${kind}`).join(','),
);

type NamedFile = Pick<File, 'name'>;

export function sourceKindOf({ name }: NamedFile): SourceKind | null {
  return SOURCE_KINDS.find((kind) => name.toLowerCase().endsWith(`.${kind}`)) ?? null;
}

/** Whether only OneNote makes such files. A ZIP can be anything, see isOneNoteZip.ts. */
export function isDirectOneNoteFile(file: NamedFile): boolean {
  const kind = sourceKindOf(file);
  return kind === 'one' || kind === 'onepkg';
}

export function isZipFile(file: NamedFile): boolean {
  return sourceKindOf(file) === 'zip';
}
