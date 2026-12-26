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
export {
  canBelongTo,
  forgetNote,
  forgetNotesAbout,
  listLeftNotes,
  listNotes,
  writeNote,
  type DeviceNote,
  type NoteKind,
} from './deviceNotes';
export { collectSceneAssetIds, referencedAssetIds } from './lib/assetReferences';
export { isSameButMoved, placeBelow } from './lib/bothVersions';
export { deepEqual } from './lib/deepEqual';
export { fingerprint } from './lib/fingerprint';
export { parentsFirst, subtreeIds } from './lib/folderTree';
export { holdPageOpen } from './lib/openPages';
export { includesSave, nextSaveMark } from './lib/saveMarks';
export { daysLeft } from './lib/retention';
export { sceneHash } from './lib/sceneHash';
export { AUTO_INTERVAL_MS } from './lib/versionRules';
export { PersistenceError, type PersistenceErrorCode } from './errors';
export { ensureFiles } from './recentFiles';
export { trackWork, unfinishedWork } from './unfinishedWork';
export type { Database } from './supabase/database.types';
