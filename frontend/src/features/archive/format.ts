/**
 * Shared format for InnKI archives: both "Download my data" (.zip) and "Share as file" (.innki).
 *
 * Inside the ZIP:
 *   README.txt                         what is what, with app version and date
 *   account.json                       only in full downloads, never in shared .innki files
 *   documents/<folder>/<title>.html    readable in any browser
 *   documents/<folder>/<title>.md      plain Markdown for people and AI agents
 *   documents/<folder>/<title>.png     pictures of the writing (+ " - ai.png" when AI contributed)
 *   files/<name>                       original PDFs and pasted pictures
 *   innki/library.json                 folders and documents, see ArchivedLibrary
 *   innki/<document id>.json           the complete content of a document
 */
import type { DocumentMeta, FolderRecord } from '@/services/persistence';
import { isIos } from '@/shared/lib/platform';

export const LIBRARY_PATH = 'innki/library.json';
export const FORMAT_VERSION = 1;
export const APP_VERSION = '1.1';
export const ARCHIVE_EXTENSION = '.innki';
export const ARCHIVE_MIME_TYPE = 'application/vnd.innki+zip';
/**
 * For the file picker. iOS greys out files whose extension it does not know, such as ours (WebKit
 * bug 279606), so there it offers every file. What is picked is checked anyway.
 */
export const ARCHIVE_ACCEPT = isIos()
  ? ''
  : '.innki,.zip,application/vnd.innki+zip,application/zip';

export const contentPath = (documentId: string) => `innki/${documentId}.json`;

export interface ArchivedFile {
  /** The id by which documents refer to it. */
  id: string;
  path: string;
  contentType: string;
}

export interface ArchivedLibrary {
  format: 'innki';
  version: number;
  /** InnKI version that wrote this archive. Missing in version 1.0 downloads. */
  appVersion?: string;
  /** ISO timestamp when this archive was written. Missing in version 1.0 downloads. */
  exportedAt?: string;
  folders: FolderRecord[];
  documents: DocumentMeta[];
  files: ArchivedFile[];
}

/** Characters that Windows, macOS or Linux do not allow in names, control characters included. */
// oxlint-disable-next-line no-control-regex
const FORBIDDEN = /[\u0000-\u001f<>:"/\\|?*]/g;
const MAX_NAME_LENGTH = 80;

/** Turns a document or folder title into a single file or folder name safe on every OS. */
export function safeFileName(title: string): string {
  // Windows drops dots and spaces at the end.
  const clean = title
    .replace(FORBIDDEN, ' ')
    .replace(/ +/g, ' ')
    .slice(0, MAX_NAME_LENGTH)
    .replace(/[. ]+$/, '');
  return clean.trim().replace(/^\.+/, '') || 'Untitled';
}

/** Whether a file looks like a shared .innki file or a downloaded InnKI .zip archive. */
export function isArchiveFile(file: Pick<File, 'name' | 'type'>): boolean {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(ARCHIVE_EXTENSION) || lower.endsWith('.zip')) return true;
  return file.type === ARCHIVE_MIME_TYPE || file.type === 'application/zip';
}

/** Turns titles into file names, and numbers those that are taken. */
export class PathNames {
  private readonly taken = new Set<string>();

  /** `extension` includes its dot. */
  reserve(directory: string, title: string, extension = ''): string {
    const name = safeFileName(title);
    for (let count = 1; ; count += 1) {
      const path = `${directory}${count === 1 ? name : `${name} (${count})`}${extension}`;
      if (this.taken.has(path.toLowerCase())) continue;
      this.taken.add(path.toLowerCase());
      return path;
    }
  }

  /**
   * Reserves a unique base path (without extension) inside `directory`, so sibling files such as
   * `<base>.html`, `<base>.md` and `<base>.png` share the exact same disambiguated name.
   */
  reserveStem(directory: string, title: string): string {
    return this.reserve(directory, title, '');
  }
}
