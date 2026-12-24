/**
 * Defensive limits for untrusted OneNote files (.one, .onepkg, .zip).
 *
 * Keeps a malformed or huge notebook from exhausting browser memory, hitting Supabase's 16 MB
 * per-document jsonb cap, or freezing the app.
 */

const MB = 1024 * 1024;

export const ONENOTE_LIMITS = {
  /** Maximum uploaded container size (.one, .onepkg, or .zip). */
  maxFileBytes: 150 * MB,
  /** Maximum unpacked size across all entries in a .zip or .onepkg. */
  maxUnpackedBytes: 250 * MB,
  /** Maximum size of one .one section file. */
  maxSectionBytes: 100 * MB,
  /** Maximum ZIP entries inspected before aborting. */
  maxZipEntries: 2_000,
  /** Maximum sections imported from one notebook (the rest are skipped with a notice). */
  maxSections: 100,
  /** Maximum pages imported from one file (the rest are skipped with a notice). */
  maxPagesTotal: 300,
  /** Maximum canvas elements kept on a single draft. */
  maxElementsPerPage: 8_000,
  /** Maximum serialized DocumentContent JSON bytes (below Supabase's 16 MB jsonb limit). */
  maxDraftContentBytes: 12 * MB,
  /** Maximum size of one embedded picture uploaded to AssetStore (below Supabase's 50 MB cap). */
  maxImageBytes: 20 * MB,
  /** Maximum time the worker may spend on one step (unpacking or parsing a section). */
  workerStepTimeoutMs: 25_000,
  /** Maximum path length for ZIP/CAB entries. */
  maxPathChars: 512,
} as const;

export const ONENOTE_ACCEPT = '.one,.onepkg,.zip';

/** True for extensions that always belong to OneNote. `.zip` is sniffed separately. */
export function isDirectOneNoteFile(file: Pick<File, 'name'>): boolean {
  const lower = file.name.toLowerCase();
  return lower.endsWith('.one') || lower.endsWith('.onepkg');
}

export function isZipFile(file: Pick<File, 'name'>): boolean {
  return file.name.toLowerCase().endsWith('.zip');
}
