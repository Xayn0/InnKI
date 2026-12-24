/**
 * Bounds enforced when opening an archive from outside the app. Every byte in a shared file is
 * treated as untrusted, so these stop zip bombs, deeply nested trees and oversized documents before
 * they exhaust memory or stall the browser. People keep their downloads as a backup, though, so whatever
 * fits into an account or a browser has to stay far below them.
 */
export const ARCHIVE_LIMITS = {
  /** Maximum compressed .innki / .zip file size. */
  maxPackedBytes: 1024 * 1024 * 1024,
  /** Maximum total decompressed bytes across the archive. */
  maxUnpackedBytes: 2 * 1024 * 1024 * 1024,
  /** Maximum decompressed size of a single JSON entry. An account takes 16 MB, but compressed. */
  maxJsonBytes: 64 * 1024 * 1024,
  /** Maximum decompressed size of a single PDF or image asset. */
  maxFileBytes: 50 * 1024 * 1024,
  /** Maximum entries in the ZIP directory. */
  maxEntries: 50_000,
  /** Maximum folders in one archive. */
  maxFolders: 5_000,
  /** Maximum documents in one archive. */
  maxDocuments: 5_000,
  /** Maximum folder nesting depth (root folders are at depth 1). */
  maxFolderDepth: 100,
  /** Maximum JSON nesting depth (real InnKI documents are under 10 levels deep). */
  maxJsonDepth: 64,
  /** Maximum canvas elements in one document. */
  maxElementsPerDocument: 100_000,
  /** Maximum coordinate triples (x, y, pressure) in a single stroke. */
  maxPointsPerStroke: 500_000,
  /** Maximum total coordinate triples across all strokes of one document. */
  maxTotalStrokePoints: 5_000_000,
  /** Maximum chat messages stored in one document. */
  maxThreadMessages: 20_000,
  /** Maximum length of one chat message. */
  maxMessageChars: 100_000,
  /** Maximum length of a folder or document title. */
  maxNameChars: 500,
  /** Maximum length of a path inside the ZIP. */
  maxPathChars: 8_192,
} as const;

export type ArchiveLimits = { [K in keyof typeof ARCHIVE_LIMITS]: number };
