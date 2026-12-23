/**
 * The file behind "Download my data": a ZIP with a web page per document and the original files, which
 * open anywhere, and next to them what InnKI needs to open everything again.
 *
 *   README.txt                      what is what
 *   account.json                    name, email and usage, for signed-in users
 *   documents/<folder>/<title>.html to read
 *   files/<name>                    PDFs and pictures
 *   innki/library.json              folders and documents, see ArchivedLibrary
 *   innki/<document id>.json        the complete content of a document
 */
import type { DocumentMeta, FolderRecord } from '@/services/persistence';

export const LIBRARY_PATH = 'innki/library.json';
export const FORMAT_VERSION = 1;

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
  folders: FolderRecord[];
  documents: DocumentMeta[];
  files: ArchivedFile[];
}

/** Characters that Windows, macOS or Linux do not allow in names, control characters included. */
// oxlint-disable-next-line no-control-regex
const FORBIDDEN = /[\u0000-\u001f<>:"/\\|?*]/g;
const MAX_NAME_LENGTH = 80;

/** Turns titles into file names, and numbers those that are taken. */
export class PathNames {
  private readonly taken = new Set<string>();

  /** `extension` includes its dot. */
  reserve(directory: string, title: string, extension = ''): string {
    // Windows drops dots and spaces at the end, and several systems ignore the case.
    const clean = title
      .replace(FORBIDDEN, ' ')
      .replace(/ +/g, ' ')
      .slice(0, MAX_NAME_LENGTH)
      .replace(/[. ]+$/, '');
    const name = clean.trim().replace(/^\.+/, '') || 'Untitled';
    for (let count = 1; ; count += 1) {
      const path = `${directory}${count === 1 ? name : `${name} (${count})`}${extension}`;
      if (this.taken.has(path.toLowerCase())) continue;
      this.taken.add(path.toLowerCase());
      return path;
    }
  }
}
