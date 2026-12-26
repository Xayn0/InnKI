import type { WorkspaceRepository } from '@/services/persistence';
import { claimName } from '@/shared/lib/claimName';

export class ImportFolders {
  readonly createdIds: string[] = [];
  private readonly workspace: WorkspaceRepository;
  private readonly rootId: string | null;

  private readonly takenNames = new Map<string | null, Set<string>>();

  private readonly groupIds = new Map<string, string>();

  private constructor(
    workspace: WorkspaceRepository,
    rootId: string | null,
    namesInRoot: Set<string>,
  ) {
    this.workspace = workspace;
    this.rootId = rootId;
    this.takenNames.set(rootId, namesInRoot);
  }

  static async open(workspace: WorkspaceRepository, rootId: string | null): Promise<ImportFolders> {
    const siblings = (await workspace.listFolders()).filter(({ parentId }) => parentId === rootId);
    return new ImportFolders(workspace, rootId, new Set(siblings.map(({ name }) => name)));
  }

  async createSection(name: string, path: readonly string[]): Promise<string> {
    return this.create(name, await this.findOrCreateGroup(path));
  }

  private async findOrCreateGroup(path: readonly string[]): Promise<string | null> {
    const name = path.at(-1);
    if (name === undefined) return this.rootId;
    const key = path.join('/');
    const known = this.groupIds.get(key);
    if (known) return known;
    const id = await this.create(name, await this.findOrCreateGroup(path.slice(0, -1)));
    this.groupIds.set(key, id);
    return id;
  }

  private async create(name: string, parentId: string | null): Promise<string> {
    const taken = this.takenNames.get(parentId) ?? new Set();
    this.takenNames.set(parentId, taken);
    const folder = await this.workspace.createFolder({ name: claimName(name, taken), parentId });
    this.createdIds.push(folder.id);
    return folder.id;
  }
}
