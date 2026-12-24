/**
 * Decides whether a file in an archive from outside is what the document needs: a PDF or a picture that
 * browsers only draw. It looks at the bytes, because names and types can lie. SVG and HTML, which can run
 * scripts, are never accepted.
 */
import { strFromU8 } from 'fflate';
import { ArchiveError } from './safeZip';

/** What a document uses a file for. */
export type FileKind = 'pdf' | 'image';

const PDF_TYPE = 'application/pdf';
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'];

/** Some PDFs have a few stray bytes before the header, and after the end. */
const PDF_HEADER_SEARCH_BYTES = 1024;
const PDF_END_SEARCH_BYTES = 2048;
/** The first object of a PDF comes soon after the header. */
const PDF_OBJECT_SEARCH_BYTES = 65_536;

/** AVIF files list the formats they are compatible with at the beginning. */
const AVIF_BRANDS = ['avif', 'avis', 'mif1', 'msf1'];
const AVIF_SEARCH_BYTES = 64;

/** Returns the type to store the file with. `declaredType` is empty if the archive does not tell. */
export function checkFile(bytes: Uint8Array, kind: FileKind, declaredType: string): string {
  const declared = declaredType.trim().toLowerCase();
  if (kind === 'pdf') {
    if (declared !== '' && declared !== PDF_TYPE) {
      throw new ArchiveError('A PDF in this file has an invalid file type.');
    }
    if (!isPdf(bytes)) throw new ArchiveError('A PDF in this file is invalid or damaged.');
    return PDF_TYPE;
  }

  if (declared !== '' && !IMAGE_TYPES.includes(declared)) {
    throw new ArchiveError('A picture in this file has an unsupported file type.');
  }
  const type = findImageType(bytes);
  if (!type) throw new ArchiveError('A picture in this file is invalid or unsupported.');
  return type;
}

function findImageType(bytes: Uint8Array): string | null {
  const has = (signature: string, at = 0) => textAt(bytes, at, at + signature.length) === signature;
  if (has('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (has('\xff\xd8\xff')) return 'image/jpeg';
  if (has('GIF87a') || has('GIF89a')) return 'image/gif';
  if (has('RIFF') && has('WEBP', 8)) return 'image/webp';
  if (has('ftyp', 4) && hasAvifBrand(bytes)) return 'image/avif';
  return null;
}

/** The main brand is at 8. A version number follows, and then the compatible ones. */
function hasAvifBrand(bytes: Uint8Array): boolean {
  for (let at = 8; at < AVIF_SEARCH_BYTES; at += 4) {
    if (at !== 12 && AVIF_BRANDS.includes(textAt(bytes, at, at + 4))) return true;
  }
  return false;
}

/** A header, an end, and an object between them. A web page that contains all that is still a web page. */
function isPdf(bytes: Uint8Array): boolean {
  const beginning = textAt(bytes, 0, PDF_HEADER_SEARCH_BYTES);
  const header = beginning.indexOf('%PDF-');
  if (header === -1 || /<(html|script|!doctype)/i.test(beginning.slice(0, header))) return false;
  const end = textAt(bytes, Math.max(0, bytes.byteLength - PDF_END_SEARCH_BYTES));
  const objects = textAt(bytes, header, header + PDF_OBJECT_SEARCH_BYTES);
  return end.includes('%%EOF') && /\b\d+\s+\d+\s+obj\b/.test(objects);
}

/** One character per byte. */
function textAt(bytes: Uint8Array, start: number, end?: number): string {
  return strFromU8(bytes.subarray(start, end), true);
}
