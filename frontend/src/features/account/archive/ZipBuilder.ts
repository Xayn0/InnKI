/**
 * Builds a ZIP file piece by piece. Finished parts go into Blobs, which browsers can keep on the disk,
 * because all PDFs of an account together may not fit into the memory of a tablet.
 *
 * It uses only the synchronous half of fflate. The other half starts workers from inline code, which
 * our Content-Security-Policy forbids.
 */
import { strToU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate';

export class ZipBuilder {
  private readonly parts: Blob[] = [];
  private failure: Error | null = null;
  private readonly zip = new Zip((error, chunk) => {
    if (error) this.failure = error;
    // Copied, because its type does not rule out memory that is shared between threads.
    else this.parts.push(new Blob([new Uint8Array(chunk)]));
  });

  addText(path: string, text: string): void {
    const entry = new ZipDeflate(path);
    this.zip.add(entry);
    entry.push(strToU8(text), true);
  }

  /** For files that are compressed already, such as PDFs and pictures. */
  async addFile(path: string, file: Blob): Promise<void> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const entry = new ZipPassThrough(path);
    this.zip.add(entry);
    entry.push(bytes, true);
  }

  finish(): Blob {
    this.zip.end();
    if (this.failure) throw this.failure;
    return new Blob(this.parts, { type: 'application/zip' });
  }
}
