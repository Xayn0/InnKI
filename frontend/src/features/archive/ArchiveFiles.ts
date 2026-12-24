/** The PDFs and pictures in an archive from outside. They are checked before they are stored. */
import type { AssetStore } from '@/services/persistence';
import type { ArchivedFile } from './format';
import type { ArchiveLimits } from './limits';
import { ArchiveError, type SafeZip } from './safeZip';
import { checkFile, type FileKind } from './validateFile';

interface ArchiveFilesOptions {
  zip: SafeZip;
  listed: ArchivedFile[];
  assets: AssetStore;
  limits: ArchiveLimits;
  /** Rejects when a PDF cannot be opened. */
  verifyPdf?: (file: Blob) => Promise<void>;
}

export interface StoredFiles {
  /** An id for each file that was asked for, by the one in the archive. */
  newIds: ReadonlyMap<string, string>;
  /** Those that were not stored before. */
  addedIds: string[];
  /** False if one of them is missing or was refused. */
  isComplete: boolean;
}

export class ArchiveFiles {
  private readonly options: ArchiveFilesOptions;
  private readonly listed: ReadonlyMap<string, ArchivedFile>;
  /** The new ids by those in the archive. Several documents can show the same file. */
  private readonly storedIds = new Map<string, string>();

  constructor(options: ArchiveFilesOptions) {
    this.options = options;
    this.listed = new Map(options.listed.map((file) => [file.id, file]));
  }

  /**
   * Stores what one document needs, once all of it is checked. A refused file counts as missing, unless
   * there is no reason to open the document without it. Then this throws why it was refused.
   */
  async store(
    wanted: ReadonlyMap<string, FileKind>,
    isWorthOpening: boolean,
  ): Promise<StoredFiles> {
    const checked = await this.readAll(wanted, isWorthOpening);
    const addedIds = [...checked.keys()];
    try {
      for (const [id, file] of checked) {
        this.storedIds.set(id, await this.options.assets.put(file, { contentType: file.type }));
      }
    } catch (error) {
      await this.discard(addedIds);
      throw error;
    }

    const ids = [...wanted.keys()];
    return {
      // The old id of a missing file could be the one of something else here, so it is replaced as well.
      newIds: new Map(ids.map((id) => [id, this.storedIds.get(id) ?? crypto.randomUUID()])),
      addedIds,
      isComplete: ids.every((id) => this.storedIds.has(id)),
    };
  }

  /** Deletes files again whose document could not be stored. */
  async discard(ids: readonly string[]): Promise<void> {
    for (const id of ids) {
      const storedId = this.storedIds.get(id);
      if (storedId === undefined) continue;
      this.storedIds.delete(id);
      await this.options.assets.delete(storedId).catch(() => {});
    }
  }

  /** Those that are there, good and not stored yet. */
  private async readAll(
    wanted: ReadonlyMap<string, FileKind>,
    isWorthOpening: boolean,
  ): Promise<Map<string, Blob>> {
    const files = new Map<string, Blob>();
    for (const [id, kind] of wanted) {
      if (this.storedIds.has(id)) continue;
      try {
        const file = await this.read(id, kind);
        if (file) files.set(id, file);
      } catch (error) {
        if (!(error instanceof ArchiveError) || !isWorthOpening) throw error;
        console.error('A file in the archive was refused', error);
      }
    }
    return files;
  }

  /** Null if the file is missing. */
  private async read(id: string, kind: FileKind): Promise<Blob | null> {
    const { zip, limits, verifyPdf } = this.options;
    const listed = this.listed.get(id);
    const bytes = listed && zip.read(listed.path, limits.maxFileBytes);
    if (!bytes) return null;
    const file = new Blob([bytes], { type: checkFile(bytes, kind, listed.contentType) });
    if (kind === 'pdf') {
      await verifyPdf?.(file).catch((cause: unknown) => {
        throw new ArchiveError('A PDF in this file is invalid or damaged.', { cause });
      });
    }
    return file;
  }
}
