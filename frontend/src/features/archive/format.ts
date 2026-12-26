import type { DocumentMeta, FolderRecord } from '@/services/persistence';
import { acceptUnknownExtensions } from '@/shared/lib/pickFiles';

export const LIBRARY_PATH = 'innki/library.json';
export const FORMAT_VERSION = 1;
export const ARCHIVE_EXTENSION = '.innki';
export const ARCHIVE_MIME_TYPE = 'application/vnd.innki+zip';

export const ARCHIVE_ACCEPT = acceptUnknownExtensions(
  '.innki,.zip,application/vnd.innki+zip,application/zip',
);

export const contentPath = (documentId: string) => `innki/${documentId}.json`;

export interface ArchivedFile {
  id: string;
  path: string;
  contentType: string;
}

export interface ArchivedLibrary {
  format: 'innki';
  version: number;

  appVersion?: string;

  exportedAt?: string;
  folders: FolderRecord[];
  documents: DocumentMeta[];
  files: ArchivedFile[];
}

const FORBIDDEN = /[\u0000-\u001f<>:"/\\|?*]/g;
const MAX_NAME_LENGTH = 80;

export function safeFileName(title: string): string {
  const clean = title
    .replace(FORBIDDEN, ' ')
    .replace(/ +/g, ' ')
    .slice(0, MAX_NAME_LENGTH)
    .replace(/[. ]+$/, '');
  return clean.trim().replace(/^\.+/, '') || 'Untitled';
}

export function isArchiveFile(file: Pick<File, 'name' | 'type'>): boolean {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(ARCHIVE_EXTENSION) || lower.endsWith('.zip')) return true;
  return file.type === ARCHIVE_MIME_TYPE || file.type === 'application/zip';
}

export class PathNames {
  private readonly taken = new Set<string>();

  reserve(directory: string, title: string, extension = ''): string {
    const name = safeFileName(title);
    for (let count = 1; ; count += 1) {
      const path = `${directory}${count === 1 ? name : `${name} (${count})`}${extension}`;
      if (this.taken.has(path.toLowerCase())) continue;
      this.taken.add(path.toLowerCase());
      return path;
    }
  }
}
