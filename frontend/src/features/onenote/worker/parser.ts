/** Loads the parser, which is written in Rust (onenote-wasm/) and compiled to public/onenote/. */

/** Results stay in the memory of the parser until `free` is called. */
interface SectionHandle {
  /** A `ParsedSection`. */
  metadata_json(): string;
  image_count(): number;
  /** Can be taken once. */
  take_image(index: number): Uint8Array<ArrayBuffer>;
  free(): void;
}

interface PackageHandle {
  /** `{ entries: Array<{ path: string }> }`, with sections and tables of contents only. */
  manifest_json(): string;
  /** Can be taken once. */
  take_entry(index: number): Uint8Array<ArrayBuffer>;
}

/** Finds the order of the sections. It is in files of their own, the tables of contents. */
interface TocResolver {
  add_toc(path: string, data: Uint8Array): void;
  /** `{ paths: string[] }` */
  set_sections_json(json: string): void;
  /** An `Array<{ path: string; groups: string[] }>` */
  resolve_json(): string;
}

/** What goes wrong is thrown as a text that begins with "ENCRYPTED:", "NOT_A_SECTION:" or "CORRUPT:". */
export interface OneNoteParser {
  parse_section(fileName: string, data: Uint8Array): SectionHandle;
  unpack_onepkg(data: Uint8Array): PackageHandle;
  TocResolver: new () => TocResolver;
}

interface ParserModule extends OneNoteParser {
  default(options: { module_or_path: string }): Promise<unknown>;
}

export async function loadParser(baseUrl: string): Promise<OneNoteParser> {
  const addressOf = (file: string) => new URL(`onenote/${file}`, baseUrl).href;
  const address = addressOf('innki_onenote_wasm.js');
  const parser = (await import(/* @vite-ignore */ address)) as ParserModule;
  await parser.default({ module_or_path: addressOf('innki_onenote_wasm_bg.wasm') });
  return parser;
}

export function isEncryptedError(error: unknown): boolean {
  return String(error).startsWith('ENCRYPTED:');
}

/** The part that is written for people. */
export function parserErrorText(error: unknown): string {
  return String(error).replace(/^[A-Z_]+:/, '');
}
