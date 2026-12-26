import { spawnSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const PROJECT = 'ltivrldmmfhujhuujafb';
const FRONTEND = fileURLToPath(new URL('..', import.meta.url));

const OUTPUT = fileURLToPath(new URL('../../shared-notes', import.meta.url));

const MAX_ANSWER_BYTES = 256 * 1024 * 1024;

const REMINDER = `These are the notes of people who allow the developer of InnKI to read them, to find problems
and improve InnKI, and for nothing else.

Delete this folder when you have read them. Do not copy or pass on anything in it, and do not
give it to an AI service.
`;

type Row = Record<string, unknown>;

type ToPages = (notes: Row[]) => Array<{ path: string; html: string }>;

function query(sql: string): Row[] {
  const flags = `--remote=${PROJECT} --read-only --agent no --output-format json`;

  const { status, stdout, stderr } = spawnSync(`supabase db query ${flags} "${sql}"`, {
    shell: true,
    encoding: 'utf8',
    maxBuffer: MAX_ANSWER_BYTES,
  });
  if (status !== 0) throw new Error(`The database could not be asked:\n${stderr}`);
  return JSON.parse(stdout) as Row[];
}

function readNotes(): Row[] {
  const ids = query('select document_id from admin.shared_notes');
  return ids.flatMap(({ document_id: id }) =>
    query(`select * from admin.shared_notes where document_id = '${String(id)}'`),
  );
}

async function loadToPages(): Promise<ToPages> {
  const server = await createServer({
    root: FRONTEND,
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true },
  });
  try {
    const module = await server.ssrLoadModule('/src/features/archive/sharedNotes.ts');
    return module.sharedNotesPages as ToPages;
  } finally {
    await server.close();
  }
}

await rm(OUTPUT, { recursive: true, force: true });
const notes = readNotes();
if (notes.length === 0) {
  console.log('Nobody shares notes at the moment.');
} else {
  const toPages = await loadToPages();
  const files = [...toPages(notes), { path: 'DELETE AFTER USE.txt', html: REMINDER }];
  for (const { path, html } of files) {
    const file = join(OUTPUT, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, html);
  }
  console.log(`Documents: ${notes.length}. Open ${join(OUTPUT, 'index.html')}`);
  console.log('Delete the folder when you have read them.');
}
