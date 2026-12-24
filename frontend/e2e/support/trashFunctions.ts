/**
 * A stand-in for the database functions behind Recently deleted. The real ones are in supabase/migrations
 * and tested by supabase/tests/history_rules.test.sql.
 */
export type Row = Record<string, unknown>;

/** The rows of the tables that the functions work on. */
export interface TrashTables {
  folders: Row[];
  documents: Row[];
  documentVersions: Row[];
  deletedFolders: Row[];
  deletedDocuments: Row[];
}

/** `item` is the id of a document, or of a folder with everything in it. Only rows of `owner` count. */
export function moveToTrash(tables: TrashTables, owner: string, item: string): void {
  const deleted_at = new Date().toISOString();
  const { folders, documents } = takeWithContent(tables, owner, item);
  tables.deletedFolders.push(
    ...folders.map((folder) => ({ ...folder, deleted_at, root_folder_id: item })),
  );
  tables.deletedDocuments.push(
    ...documents.map((document) => ({
      ...document,
      deleted_at,
      root_folder_id: document.id === item ? null : item,
    })),
  );
}

/** Removes a document, or a folder with everything in it, as deleting a folder does in any case. */
export function takeWithContent(
  tables: TrashTables,
  owner: string,
  item: string,
): { folders: Row[]; documents: Row[] } {
  const subtree = new Set<unknown>([item]);
  for (const id of subtree) {
    for (const folder of tables.folders) if (folder.parent_id === id) subtree.add(folder.id);
  }
  const isMine = ({ owner_id }: Row) => owner_id === owner;
  return {
    folders: take(tables.folders, (row) => isMine(row) && subtree.has(row.id)),
    documents: take(
      tables.documents,
      (row) => isMine(row) && (row.id === item || subtree.has(row.folder_id)),
    ),
  };
}

/** Returns the ids of the documents. */
export function restoreFromTrash(tables: TrashTables, owner: string, item: string): unknown[] {
  tables.folders.push(...take(tables.deletedFolders, isPartOf(owner, item)));
  const documents = take(tables.deletedDocuments, isPartOf(owner, item));
  for (const document of documents) {
    const hasFolder = tables.folders.some(({ id }) => id === document.folder_id);
    tables.documents.push({ ...document, folder_id: hasFolder ? document.folder_id : null });
  }
  return documents.map(({ id }) => id);
}

/** Null stands for everything. Returns the files that were used. */
export function deleteFromTrash(tables: TrashTables, owner: string, item: string | null): string[] {
  take(tables.deletedFolders, isPartOf(owner, item));
  const documents = take(tables.deletedDocuments, isPartOf(owner, item));
  const ids = new Set(documents.map(({ id }) => id));
  const versions = take(tables.documentVersions, ({ document_id }) => ids.has(document_id));
  return [...documents, ...versions].flatMap(filesOf);
}

export function filesOf({ asset_id, scene_asset_ids }: Row): string[] {
  return [...(asset_id ? [`${asset_id}`] : []), ...((scene_asset_ids ?? []) as string[])];
}

function isPartOf(owner: string, item: string | null): (row: Row) => boolean {
  return ({ owner_id, id, root_folder_id }) =>
    owner_id === owner && (item === null || id === item || root_folder_id === item);
}

/** Removes the matching rows from a table and returns them. */
function take(rows: Row[], matches: (row: Row) => boolean): Row[] {
  const taken = rows.filter(matches);
  for (const row of taken) rows.splice(rows.indexOf(row), 1);
  return taken;
}
