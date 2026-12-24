/**
 * The worker that reads a OneNote file and sends its sections one by one. Reading takes a while and may
 * hang on a broken file. Here, it does not block the app, which can end it at any time.
 */
import { ONENOTE_LIMITS } from '../model/limits';
import type { ParsedSection } from '../model/parsedSection';
import { openNotebook, type Notebook } from './openNotebook';
import { isEncryptedError, loadParser, type OneNoteParser } from './parser';
import type { StartMessage, WorkerMessage } from './protocol';

/** Where a section is in the notebook. */
interface SectionPlace {
  path: string;
  /** The section groups around it, from the outside in. */
  groups: string[];
}

self.addEventListener('message', (event: MessageEvent<StartMessage>) => {
  readFile(event.data).then(
    () => post({ type: 'done' }),
    (error: unknown) =>
      post({ type: 'failed', reason: error instanceof Error ? error.message : String(error) }),
  );
});

async function readFile({ kind, fileName, bytes, baseUrl }: StartMessage): Promise<void> {
  postProgress('Loading OneNote importer…');
  const parser = await loadParser(baseUrl);
  if (kind === 'onepkg') postProgress('Unpacking OneNote package…');
  if (kind === 'zip') postProgress('Reading OneNote ZIP archive…');
  const notebook = openNotebook(parser, kind, fileName, new Uint8Array(bytes));

  const places = findPlaces(parser, notebook);
  const total = Math.min(places.length, ONENOTE_LIMITS.maxSections);
  if (places.length > total) post({ type: 'too-many-sections', leftOut: places.length - total });
  for (const [index, { path, groups }] of places.slice(0, total).entries()) {
    const name = path.split('/').at(-1) ?? path;
    postProgress(readingMessage(name, index, total), index, total);
    try {
      const { section, images } = parseSection(parser, name, notebook.read(path));
      post({ type: 'section', index, total, groups, section, images }, images);
    } catch (error) {
      post({ type: 'unreadable-section', isEncrypted: isEncryptedError(error) });
    }
  }
}

/** All sections in the order of the notebook. Those that it does not mention come last. */
function findPlaces(parser: OneNoteParser, { sectionPaths, tocs }: Notebook): SectionPlace[] {
  const resolver = new parser.TocResolver();
  for (const { path, data } of tocs) resolver.add_toc(path, data);
  resolver.set_sections_json(JSON.stringify({ paths: sectionPaths }));
  return JSON.parse(resolver.resolve_json()) as SectionPlace[];
}

function parseSection(
  parser: OneNoteParser,
  fileName: string,
  data: Uint8Array,
): { section: ParsedSection; images: ArrayBuffer[] } {
  const handle = parser.parse_section(fileName, data);
  try {
    return {
      section: JSON.parse(handle.metadata_json()) as ParsedSection,
      images: Array.from(
        { length: handle.image_count() },
        (_, index) => handle.take_image(index).buffer,
      ),
    };
  } finally {
    handle.free();
  }
}

function readingMessage(fileName: string, index: number, total: number): string {
  const name = fileName.replace(/\.one$/i, '').trim() || 'Untitled section';
  return total > 1 ? `Reading section “${name}” (${index + 1} of ${total})…` : `Reading “${name}”…`;
}

function postProgress(message: string, done = 0, total = 1): void {
  post({ type: 'progress', progress: { message, done, total } });
}

/** What is in `transfer` is handed over instead of copied. */
function post(message: WorkerMessage, transfer: Transferable[] = []): void {
  self.postMessage(message, { transfer });
}
