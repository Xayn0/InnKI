/** Documents and archives for the tests of this feature. */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { createEmptyScene, type CanvasElement, type ElementType } from '@/features/canvas';
import type { DocumentContent } from '@/services/persistence';
import { contentPath, LIBRARY_PATH, type ArchivedLibrary } from './format';

/** Only what the checks look for. */
export const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
]);
export const PDF = strToU8('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');

type Fields<T extends ElementType> = Omit<
  Extract<CanvasElement, { type: T }>,
  'id' | 'type' | 'author' | 'createdAt' | 'x' | 'y' | 'width' | 'height'
> &
  Partial<CanvasElement>;

/** An element of the user with an ordinary place and size. */
export function element<T extends ElementType>(
  id: string,
  type: T,
  fields: Fields<T>,
): CanvasElement {
  const place = { x: 0, y: 0, width: 100, height: 50 };
  return { id, type, author: 'user', createdAt: 0, ...place, ...fields } as CanvasElement;
}

export function stroke(id: string, fields: Partial<CanvasElement> = {}): CanvasElement {
  return element(id, 'stroke', {
    tool: 'pen',
    color: 'ink.default',
    size: 3,
    points: [0, 0, 0.5, 30, 16, 0.5],
    simulatePressure: false,
    ...fields,
  });
}

export function text(id: string, content: string, fields: Partial<CanvasElement> = {}) {
  return element(id, 'text', { text: content, fontSize: 18, color: 'ink.default', ...fields });
}

export function image(id: string, assetId: string): CanvasElement {
  return element(id, 'image', { assetId });
}

export function contentOf(...elements: CanvasElement[]): DocumentContent {
  return {
    scene: {
      ...createEmptyScene(),
      elements: Object.fromEntries(elements.map((item) => [item.id, item])),
      order: elements.map(({ id }) => id),
    },
    camera: null,
    thread: [],
  };
}

type Entries = Record<string, Uint8Array | string | object>;

/** Not compressed, because that takes long for large files. */
export function zipOf(entries: Entries): Blob {
  const files = Object.entries(entries).map(([path, data]) => {
    // Not `instanceof`: the bytes of fflate come from outside of jsdom.
    if (ArrayBuffer.isView(data)) return [path, data];
    return [path, strToU8(typeof data === 'string' ? data : JSON.stringify(data))];
  });
  return new Blob([new Uint8Array(zipSync(Object.fromEntries(files), { level: 0 }))]);
}

/** An archive as somebody else could write it: `library` and `contents`, by document id, can be anything. */
export function archiveOf(
  library: { [K in keyof ArchivedLibrary]?: unknown },
  contents: Entries = {},
  files: Entries = {},
): Blob {
  const documents = Object.entries(contents).map(([id, content]) => [contentPath(id), content]);
  return zipOf({
    [LIBRARY_PATH]: { version: 1, ...library },
    ...Object.fromEntries(documents),
    ...files,
  });
}

export async function unpack(archive: Blob): Promise<Record<string, Uint8Array>> {
  return unzipSync(new Uint8Array(await archive.arrayBuffer()));
}

/** All names and texts in an archive, to look for something that must not be there. */
export function allText(entries: Record<string, Uint8Array>): string {
  return Object.entries(entries)
    .map(([path, bytes]) => `${path}\n${path.endsWith('.png') ? '' : strFromU8(bytes)}`)
    .join('\n');
}
