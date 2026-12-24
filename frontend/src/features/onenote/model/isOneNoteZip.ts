/** Tells a notebook from OneNote on the web from other ZIP files, by the names of the files in it. */
import { zipEntries } from '@/shared/lib/readZip';
import { ONENOTE_LIMITS } from './limits';

/** Only our own downloads have this one. */
const INNKI_LIBRARY = 'innki/library.json';

export async function isOneNoteZip(file: Blob): Promise<boolean> {
  if (file.size > ONENOTE_LIMITS.maxFileBytes) return false;
  const paths: string[] = [];
  try {
    for (const { path } of zipEntries(new Uint8Array(await file.arrayBuffer()))) {
      paths.push(path.toLowerCase());
      if (paths.length > ONENOTE_LIMITS.maxZipEntries) return false;
    }
  } catch {
    return false;
  }
  const hasSections = paths.some((path) => path.endsWith('.one') || path.endsWith('.onetoc2'));
  return hasSections && !paths.includes(INNKI_LIBRARY);
}
