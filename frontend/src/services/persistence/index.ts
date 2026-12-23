/**
 * Entry point of the persistence layer. See ARCHITECTURE.md §3.5.
 *
 * getRepositories() returns the IndexedDB repositories for guests and the Supabase repositories
 * for signed-in users.
 */
export type * from './types';
export type { ImportResult } from './importLocalDocuments';
export {
  announceNewDocuments,
  connectAccount,
  disconnectAccount,
  getRepositories,
  importDocumentsFromDevice,
  listDocumentsOnDevice,
  loadDocumentOnDevice,
  openForReading,
  subscribeToRepositories,
  useRepositories,
} from './activeRepositories';
export { collectSceneAssetIds, referencedAssetIds } from './lib/assetReferences';
export { parentsFirst, subtreeIds } from './lib/folderTree';
export { PersistenceError, type PersistenceErrorCode } from './errors';
export type { Database } from './supabase/database.types';
