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

  verifyPdf?: (file: Blob) => Promise<void>;
}

export interface StoredFiles {
  newIds: ReadonlyMap<string, string>;

  addedIds: string[];

  isComplete: boolean;
}

export class ArchiveFiles {
  private readonly options: ArchiveFilesOptions;
  private readonly listed: ReadonlyMap<string, ArchivedFile>;

  private readonly storedIds = new Map<string, string>();

  constructor(options: ArchiveFilesOptions) {
    this.options = options;
    this.listed = new Map(options.listed.map((file) => [file.id, file]));
  }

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
      newIds: new Map(ids.map((id) => [id, this.storedIds.get(id) ?? crypto.randomUUID()])),
      addedIds,
      isComplete: ids.every((id) => this.storedIds.has(id)),
    };
  }

  async discard(ids: readonly string[]): Promise<void> {
    for (const id of ids) {
      const storedId = this.storedIds.get(id);
      if (storedId === undefined) continue;
      this.storedIds.delete(id);
      await this.options.assets.delete(storedId).catch(() => {});
    }
  }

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
