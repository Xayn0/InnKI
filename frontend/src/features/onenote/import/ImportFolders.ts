/**
 * The folders that an import creates: one for the notebook, one for every section group, and one for every
 * section. A name that is taken gets a number.
 */
import type { WorkspaceRepository } from '@/services/persistence';
import { claimName } from '@/shared/lib/claimName';

export class ImportFolders {
  /** All folders so far, in the order in which they were created. */
  readonly createdIds: string[] = [];
  private readonly workspace: WorkspaceRepository;
  private readonly rootId: string | null;
  /** The names in every folder that the import adds folders to. */
  private readonly takenNames = new Map<string | null, Set<string>>();
  /** The folders of the notebook and its groups, by their path. */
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

  /** `rootId` is the folder that everything goes into. Null is the top level. */
  static async open(workspace: WorkspaceRepository, rootId: string | null): Promise<ImportFolders> {
    const siblings = (await workspace.listFolders()).filter(({ parentId }) => parentId === rootId);
    return new ImportFolders(workspace, rootId, new Set(siblings.map(({ name }) => name)));
  }

  /** A new folder. `path` has the names of the notebook and the groups that it is in. */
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
