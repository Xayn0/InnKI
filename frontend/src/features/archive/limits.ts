export const ARCHIVE_LIMITS = {
  maxPackedBytes: 1024 * 1024 * 1024,

  maxUnpackedBytes: 2 * 1024 * 1024 * 1024,

  maxJsonBytes: 64 * 1024 * 1024,

  maxFileBytes: 50 * 1024 * 1024,

  maxEntries: 50_000,

  maxFolders: 5_000,

  maxDocuments: 5_000,

  maxFolderDepth: 100,

  maxJsonDepth: 64,

  maxElementsPerDocument: 100_000,

  maxPointsPerStroke: 500_000,

  maxTotalStrokePoints: 5_000_000,

  maxThreadMessages: 20_000,

  maxMessageChars: 100_000,

  maxNameChars: 500,

  maxPathChars: 8_192,
} as const;

export type ArchiveLimits = { [K in keyof typeof ARCHIVE_LIMITS]: number };
