/**
 * Web Worker that lazily loads the OneNote WebAssembly parser from `/onenote/`, unpacks
 * `.onepkg` / `.zip` containers safely, and streams parsed sections back one by one.
 *
 * Isolating parsing here keeps the UI responsive and lets the main thread enforce a hard timeout
 * or cancel mid-import by terminating the worker.
 */
import { ONENOTE_LIMITS } from '../model/limits';
import { extractZipEntry, listOneNoteZipEntries, OneNoteZipError } from '../model/sniffZip';
import type { ParsedSection } from '../model/types';
import type { WorkerOutboundMessage, WorkerStartMessage } from './protocol';

interface WasmSectionHandle {
  metadata_json(): string;
  image_count(): number;
  take_image(index: number): Uint8Array;
  free(): void;
}

interface WasmOnepkgHandle {
  manifest_json(): string;
  entry_count(): number;
  take_entry(index: number): Uint8Array;
  free(): void;
}

interface WasmTocResolver {
  add_toc(path: string, data: Uint8Array): void;
  set_sections_json(json: string): void;
  resolve_json(): string;
  free(): void;
}

interface OneNoteWasmModule {
  default(input?: { module_or_path: string }): Promise<unknown>;
  parse_section(fileName: string, data: Uint8Array): WasmSectionHandle;
  unpack_onepkg(data: Uint8Array): WasmOnepkgHandle;
  TocResolver: new () => WasmTocResolver;
}

interface OrderedSection {
  path: string;
  groups: string[];
}

let cachedWasm: Promise<OneNoteWasmModule> | null = null;

function loadWasm(baseUrl: string): Promise<OneNoteWasmModule> {
  if (!cachedWasm) {
    cachedWasm = (async () => {
      const glueUrl = new URL('onenote/innki_onenote_wasm.js', baseUrl).href;
      const wasmUrl = new URL('onenote/innki_onenote_wasm_bg.wasm', baseUrl).href;
      const mod = (await import(/* @vite-ignore */ glueUrl)) as OneNoteWasmModule;
      await mod.default({ module_or_path: wasmUrl });
      return mod;
    })();
  }
  return cachedWasm;
}

function post(message: WorkerOutboundMessage, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    self.postMessage(message, { transfer });
  } else {
    self.postMessage(message);
  }
}

self.addEventListener('message', (event: MessageEvent<WorkerStartMessage>) => {
  const msg = event.data;
  if (msg.type !== 'start') return;
  void run(msg).catch((error) => {
    const detail = error instanceof Error ? error.message : String(error);
    post({ type: 'fatal', message: detail });
  });
});

async function run(msg: WorkerStartMessage): Promise<void> {
  post({
    type: 'progress',
    phase: 'loading',
    message: 'Loading OneNote importer…',
    done: 0,
    total: 1,
  });
  const wasm = await loadWasm(msg.baseUrl);
  const bytes = new Uint8Array(msg.bytes);

  if (msg.kind === 'one') {
    post({ type: 'plan', totalSections: 1, truncatedSections: 0 });
    parseAndEmitSection(wasm, msg.fileName, bytes, 0, 1, []);
    post({ type: 'done' });
    return;
  }

  if (msg.kind === 'onepkg') {
    post({
      type: 'progress',
      phase: 'unpacking',
      message: 'Unpacking OneNote package…',
      done: 0,
      total: 1,
    });
    runOnepkg(wasm, bytes);
    post({ type: 'done' });
    return;
  }

  post({
    type: 'progress',
    phase: 'unpacking',
    message: 'Reading OneNote ZIP archive…',
    done: 0,
    total: 1,
  });
  runZip(wasm, bytes);
  post({ type: 'done' });
}

function runOnepkg(wasm: OneNoteWasmModule, bytes: Uint8Array): void {
  let pkg: WasmOnepkgHandle;
  try {
    pkg = wasm.unpack_onepkg(bytes);
  } catch (error) {
    throw new Error(stripErrorPrefix(error) || 'Could not unpack this .onepkg archive.');
  }

  try {
    const manifest = JSON.parse(pkg.manifest_json()) as {
      entries: Array<{ path: string; size: number }>;
    };
    const indexByPath = new Map<string, number>();
    const tocs: Array<{ path: string; data: Uint8Array }> = [];
    const sectionPaths: string[] = [];

    for (let i = 0; i < manifest.entries.length; i += 1) {
      const entry = manifest.entries[i]!;
      const lower = entry.path.toLowerCase();
      if (lower.endsWith('.onetoc2')) {
        tocs.push({ path: entry.path, data: pkg.take_entry(i) });
      } else if (lower.endsWith('.one')) {
        indexByPath.set(entry.path, i);
        sectionPaths.push(entry.path);
      }
    }

    const ordered = resolveOrder(wasm, tocs, sectionPaths);
    const limited = ordered.slice(0, ONENOTE_LIMITS.maxSections);
    const truncatedSections = Math.max(0, ordered.length - limited.length);
    post({ type: 'plan', totalSections: limited.length, truncatedSections });

    for (let i = 0; i < limited.length; i += 1) {
      const item = limited[i]!;
      const idx = indexByPath.get(item.path);
      if (idx === undefined) continue;
      const sectionBytes = pkg.take_entry(idx);
      const name = baseName(item.path);
      parseAndEmitSection(wasm, name, sectionBytes, i, limited.length, item.groups);
    }
  } finally {
    pkg.free();
  }
}

function runZip(wasm: OneNoteWasmModule, bytes: Uint8Array): void {
  const entries = listOneNoteZipEntries(bytes);
  if (entries.size === 0) {
    throw new OneNoteZipError('No OneNote sections (.one) were found in this ZIP archive.');
  }

  const tocs: Array<{ path: string; data: Uint8Array }> = [];
  const sectionPaths: string[] = [];
  let remainingBudget: number = ONENOTE_LIMITS.maxUnpackedBytes;

  for (const [normPath, info] of entries) {
    const lower = normPath.toLowerCase();
    if (lower.endsWith('.onetoc2')) {
      try {
        const cap = Math.min(ONENOTE_LIMITS.maxSectionBytes, remainingBudget);
        const data = extractZipEntry(bytes, info.name, cap);
        remainingBudget -= data.byteLength;
        tocs.push({ path: normPath, data });
      } catch {
        // Broken TOC is non-fatal; sections will still be imported alphabetically.
      }
    } else if (lower.endsWith('.one')) {
      sectionPaths.push(normPath);
    }
  }

  const ordered = resolveOrder(wasm, tocs, sectionPaths);
  const limited = ordered.slice(0, ONENOTE_LIMITS.maxSections);
  const truncatedSections = Math.max(0, ordered.length - limited.length);
  post({ type: 'plan', totalSections: limited.length, truncatedSections });

  for (let i = 0; i < limited.length; i += 1) {
    const item = limited[i]!;
    const info = entries.get(item.path);
    if (!info) continue;
    const name = baseName(item.path);
    try {
      const cap = Math.min(ONENOTE_LIMITS.maxSectionBytes, remainingBudget);
      const sectionBytes = extractZipEntry(bytes, info.name, cap);
      remainingBudget -= sectionBytes.byteLength;
      parseAndEmitSection(wasm, name, sectionBytes, i, limited.length, item.groups);
    } catch (error) {
      post({
        type: 'section-error',
        index: i,
        total: limited.length,
        sectionName: stripExt(name),
        reason: 'corrupt',
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

function resolveOrder(
  wasm: OneNoteWasmModule,
  tocs: ReadonlyArray<{ path: string; data: Uint8Array }>,
  sectionPaths: string[],
): OrderedSection[] {
  const resolver = new wasm.TocResolver();
  try {
    for (const toc of tocs) resolver.add_toc(toc.path, toc.data);
    resolver.set_sections_json(JSON.stringify({ paths: sectionPaths }));
    return JSON.parse(resolver.resolve_json()) as OrderedSection[];
  } finally {
    resolver.free();
  }
}

function parseAndEmitSection(
  wasm: OneNoteWasmModule,
  fileName: string,
  bytes: Uint8Array,
  index: number,
  total: number,
  groups: string[],
): void {
  const displayName = stripExt(fileName);
  post({
    type: 'progress',
    phase: 'parsing',
    message:
      total > 1
        ? `Reading section “${displayName}” (${index + 1} of ${total})…`
        : `Reading “${displayName}”…`,
    done: index,
    total,
  });

  let handle: WasmSectionHandle;
  try {
    handle = wasm.parse_section(fileName, bytes);
  } catch (error) {
    const raw =
      typeof error === 'string' ? error : error instanceof Error ? error.message : String(error);
    const { reason, detail } = classifyWireError(raw);
    post({
      type: 'section-error',
      index,
      total,
      sectionName: displayName,
      reason,
      detail,
    });
    return;
  }

  try {
    const section = JSON.parse(handle.metadata_json()) as ParsedSection;
    const imageCount = handle.image_count();
    const images: ArrayBuffer[] = [];
    for (let i = 0; i < imageCount; i += 1) {
      const view = handle.take_image(i);
      const copy = new Uint8Array(view.byteLength);
      copy.set(view);
      images.push(copy.buffer);
    }
    post({ type: 'section', index, total, groups, section, images }, images);
  } finally {
    handle.free();
  }
}

function classifyWireError(raw: string): {
  reason: 'encrypted' | 'not-a-section' | 'corrupt';
  detail: string;
} {
  if (raw.startsWith('ENCRYPTED:')) {
    return { reason: 'encrypted', detail: raw.slice('ENCRYPTED:'.length) };
  }
  if (raw.startsWith('NOT_A_SECTION:')) {
    return { reason: 'not-a-section', detail: raw.slice('NOT_A_SECTION:'.length) };
  }
  return { reason: 'corrupt', detail: stripErrorPrefix(raw) };
}

function stripErrorPrefix(error: unknown): string {
  const raw =
    typeof error === 'string' ? error : error instanceof Error ? error.message : String(error);
  return raw.replace(/^(ENCRYPTED|NOT_A_SECTION|CORRUPT):/, '').trim();
}

function baseName(path: string): string {
  const parts = path.split('/');
  return parts.at(-1) ?? path;
}

function stripExt(name: string): string {
  return name.replace(/\.one$/i, '').trim() || 'Untitled section';
}
