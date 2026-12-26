import {
  parentsFirst,
  type CreateDocumentInput,
  type DocumentMeta,
  type FolderRecord,
  type WorkspaceRepository,
} from '@/services/persistence';
import { claimName } from '@/shared/lib/claimName';
import type { ListedFolder } from './readLibrary';

export class ArchiveTarget {
  readonly folders: FolderRecord[] = [];

  readonly documents: DocumentMeta[] = [];
  private readonly workspace: WorkspaceRepository;
  private readonly rootId: string | null;

  private readonly takenNames: { folders: Set<string>; documents: Set<string> } | null;

  private readonly folderIds = new Map<string, string>();

  private readonly removals: Array<() => Promise<void>> = [];

  private constructor(
    workspace: WorkspaceRepository,
    rootId: string | null,
    takenNames: ArchiveTarget['takenNames'],
  ) {
    this.workspace = workspace;
    this.rootId = rootId;
    this.takenNames = takenNames;
  }

  static async existing(
    workspace: WorkspaceRepository,
    folderId: string | null,
  ): Promise<ArchiveTarget> {
    const [folders, documents] = await Promise.all([
      workspace.listFolders(),
      workspace.listDocuments(),
    ]);
    return new ArchiveTarget(workspace, folderId, {
      folders: new Set(folders.filter((f) => f.parentId === folderId).map(({ name }) => name)),
      documents: new Set(documents.filter((d) => d.folderId === folderId).map((d) => d.title)),
    });
  }

  static async newFolder(
    workspace: WorkspaceRepository,
    name: string,
    parentId: string | null,
  ): Promise<ArchiveTarget> {
    const { id } = await workspace.createFolder({ name, parentId });
    const target = new ArchiveTarget(workspace, id, null);
    target.removals.push(() => workspace.deleteFolder(id));
    return target;
  }

  async addFolders(folders: ListedFolder[]): Promise<void> {
    for (const folder of parentsFirst(folders)) {
      const parentId = this.newFolderId(folder.parentId);
      const isAtRoot = parentId === this.rootId;
      const taken = isAtRoot ? this.takenNames?.folders : undefined;
      const name = taken ? claimName(folder.name, taken) : folder.name;
      const created = await this.workspace.createFolder({ name, parentId });
      this.folderIds.set(folder.id, created.id);
      if (isAtRoot) {
        this.folders.push(created);
        this.removals.push(() => this.workspace.deleteFolder(created.id));
      }
    }
  }

  async addDocument(document: CreateDocumentInput): Promise<void> {
    const folderId = this.newFolderId(document.folderId);
    const isAtRoot = folderId === this.rootId;
    const taken = isAtRoot ? this.takenNames?.documents : undefined;
    const title = taken ? claimName(document.title, taken) : document.title;
    const created = await this.workspace.createDocument({ ...document, title, folderId });
    this.documents.push(created);
    if (isAtRoot) this.removals.push(() => this.workspace.deleteDocument(created.id));
  }

  async removeAll(): Promise<void> {
    for (const remove of this.removals) await remove().catch(() => {});
  }

  private newFolderId(archivedId: string | null): string | null {
    return (archivedId === null ? undefined : this.folderIds.get(archivedId)) ?? this.rootId;
  }
}
