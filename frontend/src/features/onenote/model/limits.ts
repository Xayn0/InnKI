/**
 * How much of a file from outside is accepted. A huge or malicious notebook must not fill the memory,
 * freeze the app or make drafts that an account refuses. The parser has limits of its own for what is in a
 * package and in a section, see onenote-wasm/src/package.rs and extract.rs.
 */

const MB = 1024 * 1024;

export const ONENOTE_LIMITS = {
  maxFileBytes: 150 * MB,
  /** Of all sections in a ZIP together. */
  maxUnpackedBytes: 250 * MB,
  maxSectionBytes: 100 * MB,
  maxZipEntries: 2_000,
  maxPathChars: 512,
  /** Of one file. The rest is left out, and the summary says so. */
  maxSections: 100,
  maxPagesTotal: 300,
  maxElementsPerPage: 8_000,
  /** An account takes documents of up to 16 MB. This leaves room to go on writing. */
  maxDraftContentBytes: 12 * MB,
  /** How long the worker may be silent. */
  workerStepTimeoutMs: 25_000,
} as const;
