/**
 * Validates binary files inside an archive before storing them in the user's AssetStore.
 *
 * Never trusts declared MIME types or extensions: checks magic bytes against a strict allowlist of
 * PDFs and safe raster image formats, rejecting HTML, SVG, scripts and disguised files.
 */
import { ArchiveError } from './safeZip';

export type AllowedImageMime =
  'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | 'image/avif';

export type AllowedMime = 'application/pdf' | AllowedImageMime;

const IMAGE_MIMES = new Set<string>([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
]);

/** Matches importPdf.ts: some valid PDFs have a few stray bytes before %PDF-. */
const PDF_HEADER_SEARCH_BYTES = 1024;
/** Look for %%EOF near the end of the file. */
const PDF_TAIL_SEARCH_BYTES = 2048;

const AVIF_BRANDS = new Set(['avif', 'avis', 'mif1', 'msf1']);

/** Sniffs the actual format from file bytes, or returns null when it is not an allowed format. */
export function sniffMimeType(bytes: Uint8Array): AllowedMime | null {
  if (bytes.byteLength < 8) return null;
  if (isPng(bytes)) return 'image/png';
  if (isJpeg(bytes)) return 'image/jpeg';
  if (isGif(bytes)) return 'image/gif';
  if (isWebp(bytes)) return 'image/webp';
  if (isAvif(bytes)) return 'image/avif';
  if (isPdf(bytes)) return 'application/pdf';
  return null;
}

/**
 * Verifies that `bytes` match `expectedKind` and are not a disguised or dangerous format. Returns
 * the verified MIME type to store with the asset.
 */
export function validateAssetBytes(
  bytes: Uint8Array,
  expectedKind: 'pdf' | 'image',
  declaredType: string,
): AllowedMime {
  const normalized = declaredType.trim().toLowerCase();
  if (expectedKind === 'pdf') {
    if (normalized !== '' && normalized !== 'application/pdf') {
      throw new ArchiveError('A PDF in this file has an invalid file type.');
    }
    if (!isPdf(bytes)) {
      throw new ArchiveError('A PDF in this file is invalid or damaged.');
    }
    return 'application/pdf';
  }

  if (normalized !== '' && !IMAGE_MIMES.has(normalized)) {
    throw new ArchiveError('A picture in this file has an unsupported file type.');
  }
  const sniffed = sniffMimeType(bytes);
  if (!sniffed || sniffed === 'application/pdf') {
    throw new ArchiveError('A picture in this file is invalid or unsupported.');
  }
  return sniffed;
}

function isPng(bytes: Uint8Array): boolean {
  return (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

function isJpeg(bytes: Uint8Array): boolean {
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function isGif(bytes: Uint8Array): boolean {
  const header = ascii(bytes, 0, 6);
  return header === 'GIF87a' || header === 'GIF89a';
}

function isWebp(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP';
}

function isAvif(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12 || ascii(bytes, 4, 8) !== 'ftyp') return false;
  const major = ascii(bytes, 8, 12);
  if (AVIF_BRANDS.has(major)) return true;
  // Also check compatible brands within the ftyp box (up to first 64 bytes).
  const limit = Math.min(bytes.byteLength, 64);
  for (let offset = 16; offset + 4 <= limit; offset += 4) {
    if (AVIF_BRANDS.has(ascii(bytes, offset, offset + 4))) return true;
  }
  return false;
}

/**
 * Checks PDF magic header, rejects polyglot HTML/script preambles, and verifies basic PDF trailer
 * and object markers. In the browser, readArchive can also run pdf.js on top of this.
 */
function isPdf(bytes: Uint8Array): boolean {
  const head = ascii(bytes, 0, Math.min(bytes.byteLength, PDF_HEADER_SEARCH_BYTES));
  const marker = head.indexOf('%PDF-');
  if (marker === -1) return false;
  const before = head.slice(0, marker).toLowerCase();
  if (before.includes('<html') || before.includes('<script') || before.includes('<!doctype')) {
    return false;
  }
  const tailStart = Math.max(0, bytes.byteLength - PDF_TAIL_SEARCH_BYTES);
  const tail = ascii(bytes, tailStart, bytes.byteLength);
  if (!tail.includes('%%EOF')) return false;
  // Verify at least one PDF object or cross-reference stream appears in the file.
  const body = ascii(bytes, marker, Math.min(bytes.byteLength, marker + 65_536));
  return /\b\d+\s+\d+\s+obj\b/.test(body);
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  let result = '';
  for (let index = start; index < end; index += 1) {
    result += String.fromCharCode(bytes[index] ?? 0);
  }
  return result;
}
