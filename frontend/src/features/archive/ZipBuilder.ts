import { strToU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate';

export class ZipBuilder {
  private readonly parts: Blob[] = [];
  private failure: Error | null = null;
  private readonly zip = new Zip((error, chunk) => {
    if (error) this.failure = error;
    else this.parts.push(new Blob([new Uint8Array(chunk)]));
  });

  addText(path: string, text: string): void {
    const entry = new ZipDeflate(path);
    this.zip.add(entry);
    entry.push(strToU8(text), true);
  }

  addBytes(path: string, bytes: Uint8Array): void {
    const entry = new ZipPassThrough(path);
    this.zip.add(entry);
    entry.push(bytes, true);
  }

  async addFile(path: string, file: Blob): Promise<void> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    this.addBytes(path, bytes);
  }

  finish(mimeType = 'application/zip'): Blob {
    this.zip.end();
    if (this.failure) throw this.failure;
    return new Blob(this.parts, { type: mimeType });
  }
}
