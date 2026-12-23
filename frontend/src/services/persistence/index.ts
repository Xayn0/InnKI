/**
 * Entry point of the persistence layer. See ARCHITECTURE.md §3.5.
 *
 * getRepositories() returns the IndexedDB repositories for guests and the Supabase repositories
 * for signed-in users.
 */
export type * from './types';
export type { ImportResult } from './importLocalDocuments';
export {
  connectAccount,
  disconnectAccount,
  getRepositories,
  importDocumentsFromDevice,
  listDocumentsOnDevice,
  loadDocumentOnDevice,
  subscribeToRepositories,
  useRepositories,
} from './activeRepositories';
export { subtreeIds } from './lib/folderTree';
export { PersistenceError, type PersistenceErrorCode } from './errors';
export type { Database } from './supabase/database.types';
