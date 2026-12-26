interface SectionHandle {
  metadata_json(): string;
  image_count(): number;

  take_image(index: number): Uint8Array<ArrayBuffer>;
  free(): void;
}

interface PackageHandle {
  manifest_json(): string;

  take_entry(index: number): Uint8Array<ArrayBuffer>;
}

interface TocResolver {
  add_toc(path: string, data: Uint8Array): void;

  set_sections_json(json: string): void;

  resolve_json(): string;
}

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
  const parser = (await import(address)) as ParserModule;
  await parser.default({ module_or_path: addressOf('innki_onenote_wasm_bg.wasm') });
  return parser;
}

export function isEncryptedError(error: unknown): boolean {
  return String(error).startsWith('ENCRYPTED:');
}

export function parserErrorText(error: unknown): string {
  return String(error).replace(/^[A-Z_]+:/, '');
}
