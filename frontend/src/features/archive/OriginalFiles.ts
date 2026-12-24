/** The original PDFs and pictures in an archive that is being written. Each of them is in it once. */
import type { AssetStore } from '@/services/persistence';
import type { ArchivedFile, PathNames } from './format';
import type { ZipBuilder } from './ZipBuilder';

const EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
};

export class OriginalFiles {
  private readonly assets: AssetStore;
  private readonly zip: ZipBuilder;
  private readonly names: PathNames;
  private readonly toArchivedId: (id: string) => string;
  /** By the ids in the store, not by those in the archive. */
  private readonly files = new Map<string, ArchivedFile>();

  constructor(
    assets: AssetStore,
    zip: ZipBuilder,
    names: PathNames,
    toArchivedId: (id: string) => string,
  ) {
    this.assets = assets;
    this.zip = zip;
    this.names = names;
    this.toArchivedId = toArchivedId;
  }

  /** `title` is the one of the document that shows the file. Rejects when the file cannot be read. */
  async add(assetId: string, title: string): Promise<void> {
    if (this.files.has(assetId)) return;
    const file = await this.assets.get(assetId);
    const path = this.names.reserve('files/', title, EXTENSIONS[file.type]);
    await this.zip.addFile(path, file);
    this.files.set(assetId, { id: this.toArchivedId(assetId), path, contentType: file.type });
  }

  readonly has = (assetId: string): boolean => this.files.has(assetId);

  /** The address of a file for a document in `directory`, or null if it is not in the archive. */
  addressFrom(directory: string, assetId: string): string | null {
    const file = this.files.get(assetId);
    if (!file) return null;
    const toTheTop = '../'.repeat(directory.split('/').length - 1);
    return toTheTop + file.path.split('/').map(encodeURIComponent).join('/');
  }

  list(): ArchivedFile[] {
    return [...this.files.values()];
  }
}
