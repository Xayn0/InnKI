/**
 * Bounds enforced when opening an archive from outside the app. Every byte in a shared file is
 * treated as untrusted, so these stop zip bombs, deeply nested trees and oversized documents before
 * they exhaust memory or stall the browser.
 */
export const ARCHIVE_LIMITS = {
  /** Maximum compressed .innki / .zip file size. */
  maxPackedBytes: 100 * 1024 * 1024,
  /** Maximum total decompressed bytes across the archive. */
  maxUnpackedBytes: 200 * 1024 * 1024,
  /** Maximum decompressed size of a single JSON entry (matches the 16 MB document limit). */
  maxJsonBytes: 16 * 1024 * 1024,
  /** Maximum decompressed size of a single PDF or image asset. */
  maxFileBytes: 50 * 1024 * 1024,
  /** Maximum entries in the ZIP directory. */
  maxEntries: 2_000,
  /** Maximum folders in one archive. */
  maxFolders: 500,
  /** Maximum documents in one archive. */
  maxDocuments: 500,
  /** Maximum folder nesting depth (root folders are at depth 1). */
  maxFolderDepth: 20,
  /** Maximum JSON nesting depth (real InnKI documents are under 10 levels deep). */
  maxJsonDepth: 64,
  /** Maximum canvas elements in one document. */
  maxElementsPerDocument: 20_000,
  /** Maximum coordinate triples (x, y, pressure) in a single stroke. */
  maxPointsPerStroke: 50_000,
  /** Maximum total coordinate triples across all strokes of one document. */
  maxTotalStrokePoints: 500_000,
  /** Maximum chat messages stored in one document. */
  maxThreadMessages: 2_000,
  /** Maximum length of one chat message. */
  maxMessageChars: 100_000,
  /** Maximum length of a folder or document title. */
  maxNameChars: 200,
  /** Maximum length of a path inside the ZIP. */
  maxPathChars: 512,
} as const;

export type ArchiveLimits = { [K in keyof typeof ARCHIVE_LIMITS]: number };
