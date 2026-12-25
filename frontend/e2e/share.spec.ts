/** Sharing documents and folders as `.innki` files, and opening such files, also those of attackers. */
import { expect, type Page } from '@playwright/test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { run, stubAgent } from './support/agentApi.ts';
import { block, expectInk, expectSavedElements, openEmptyDraft, tab } from './support/app.ts';
import { createPdf } from './support/createPdf.ts';
import {
  addFiles,
  besideName,
  expectRows,
  openLibrary,
  row,
  type Library,
} from './support/explorer.ts';
import { downloadedFile, dropFile } from './support/files.ts';
import { drawWithPen, line } from './support/input.ts';
import { test } from './support/test.ts';

const INNKI_TYPE = 'application/vnd.innki+zip';
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const STROKE = line({ x: 420, y: 380 }, { x: 560, y: 380 });
const ON_STROKE = { x: 490, y: 380 };

const LIBRARY: Library = [
  'Algebra/',
  ['Proofs/', ['Induction'], 'Groups'],
  'Physics/',
  'Essay',
  'Notes',
];

/** Shares what is selected with the menu of one of the rows. */
async function shareFromMenu(page: Page, name: string) {
  const { name: filename, bytes } = await downloadedFile(page, async () => {
    await row(page, name).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Share as file' }).click();
  });
  return { filename, bytes, entries: unzipSync(bytes) };
}

function readText(entries: Record<string, Uint8Array>, path: string): string {
  const bytes = entries[path];
  if (!bytes) throw new Error(`There is no ${path} in the file.`);
  return strFromU8(bytes);
}

/** A file with one document, as somebody else could make it. */
function innkiFile(
  document: { title: string; [field: string]: unknown },
  content: { element: object; thread?: object[] },
  files: Record<string, string> = {},
): Uint8Array {
  const base = { id: 'e', createdAt: 0, x: 40, y: 40, width: 300, height: 120 };
  const library = {
    format: 'innki',
    version: 1,
    folders: [],
    documents: [{ id: 'd', folderId: null, kind: 'draft', ...document }],
    files: Object.keys(files).map((path) => ({ id: path, path, contentType: '' })),
  };
  const elements = { e: { ...base, ...content.element } };
  const scene = { version: 1, paper: 'dots', elements, order: ['e'] };
  const entries = {
    'innki/library.json': JSON.stringify(library),
    'innki/d.json': JSON.stringify({ scene, camera: null, thread: content.thread ?? [] }),
    ...files,
  };
  return zipSync(
    Object.fromEntries(Object.entries(entries).map(([path, text]) => [path, strToU8(text)])),
  );
}

test('shares a draft with everything in it, and nothing else', async ({ page }) => {
  await stubAgent(page, () => run('Every subset has $2^n$ choices.'));
  await page.goto('./');
  await page.getByRole('button', { name: 'See an example' }).click();
  await expect(block(page, 'All subsets of S')).toBeVisible();
  await page.getByRole('button', { name: 'New folder' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Private Journal');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Private Journal')).toBeVisible();

  await row(page, 'Subsets of S').click();
  await drawWithPen(page, STROKE);
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await page.getByRole('textbox', { name: 'Ask the assistant' }).fill('Explain the formula');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Every subset has')).toBeVisible();
  // There is no room for both, so the assistant has closed the sidebar.
  await page.getByRole('button', { name: 'Show sidebar' }).click();

  const { filename, entries } = await shareFromMenu(page, 'Subsets of S');
  expect(filename).toBe('Subsets of S.innki');
  await expect(page.getByText('Saved “Subsets of S.innki”')).toBeVisible();
  expect(Object.keys(entries).toSorted()).toEqual([
    'README.txt',
    'documents/Subsets of S - ai.png',
    'documents/Subsets of S.html',
    'documents/Subsets of S.md',
    'documents/Subsets of S.png',
    expect.stringMatching(/^innki\/.*\.json$/),
    'innki/library.json',
  ]);
  const paths = Object.keys(entries).filter((path) => !path.endsWith('.png'));
  const everything = paths.map((path) => readText(entries, path)).join('\n');
  expect(everything).not.toContain('Private Journal');
  expect(everything).not.toContain('"saves"');

  const markdown = readText(entries, 'documents/Subsets of S.md');
  expect(markdown).toContain('# Subsets of S');
  expect(markdown).toContain('### 1. handwriting');
  expect(markdown).toContain('- Author: user');
  expect(markdown).toContain('- Author: ai');
  expect(markdown).toContain('Explain the formula');
  expect(markdown).toContain('Subsets%20of%20S%20-%20ai.png');

  const html = readText(entries, 'documents/Subsets of S.html');
  expect(html).toContain("default-src 'none'");
  expect(html).toContain('Subsets%20of%20S.md');

  const picture = [...(entries['documents/Subsets of S.png'] ?? [])];
  const highlighted = [...(entries['documents/Subsets of S - ai.png'] ?? [])];
  expect(picture.slice(0, 8)).toEqual(PNG_SIGNATURE);
  expect(highlighted.slice(0, 8)).toEqual(PNG_SIGNATURE);
  expect(highlighted.join()).not.toBe(picture.join());

  const { name } = await downloadedFile(page, async () => {
    await page.keyboard.press('Control+k');
    await page.getByPlaceholder('Search commands').fill('Share as file');
    await page.getByRole('option', { name: 'Share as file' }).click();
  });
  expect(name).toBe('Subsets of S.innki');
});

test('shares a folder, which can be dropped into another one', async ({ page }) => {
  await openLibrary(page, LIBRARY);
  const { filename, bytes, entries } = await shareFromMenu(page, 'Algebra');
  expect(filename).toBe('Algebra.innki');
  const library = readText(entries, 'innki/library.json');
  expect(library).toContain('Induction');
  expect(library).toContain('Groups');
  expect(library).not.toContain('Physics');
  expect(library).not.toContain('Essay');

  const physics = await besideName(page, 'Physics');
  await dropFile(page, row(page, 'Physics'), { name: filename, type: INNKI_TYPE, bytes }, physics);
  await expect(page.getByText('Added “Algebra” (2 documents) to “Physics”')).toBeVisible();
  await expect(row(page, 'Physics')).toHaveAttribute('aria-expanded', 'true');
  await expect(row(page, 'Algebra')).toHaveCount(2);
  await row(page, 'Algebra').first().click();
  await row(page, 'Algebra').nth(1).click();
  await expectRows(
    page,
    'Algebra',
    '  Proofs',
    '  Groups',
    'Physics',
    '  Algebra',
    '    Proofs',
    '    Groups',
    'Essay',
    'Notes',
  );
});

test('shares several documents, and opens a file from anywhere without replacing any', async ({
  page,
}) => {
  await openLibrary(page, LIBRARY);
  await row(page, 'Essay').click();
  await row(page, 'Notes').click({ modifiers: ['Control'] });
  const several = await shareFromMenu(page, 'Notes');
  expect(several.filename).toBe('InnKI (2 items).innki');
  const library = readText(several.entries, 'innki/library.json');
  expect(library).toContain('Essay');
  expect(library).toContain('Notes');
  expect(library).not.toContain('Physics');

  await row(page, 'Essay').click();
  const { filename, bytes } = await shareFromMenu(page, 'Essay');
  expect(filename).toBe('Essay.innki');

  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  await dropFile(page, page.locator('main'), { name: filename, type: INNKI_TYPE, bytes });
  await expect(page.getByText('Added “Essay 2”')).toBeVisible();
  await expect(tab(page, 'Essay 2')).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('button', { name: 'Show sidebar' }).click();
  const choosing = page.waitForEvent('filechooser');
  await addFiles(page, 'Open file');
  const file = { name: filename, mimeType: INNKI_TYPE, buffer: Buffer.from(bytes) };
  await (await choosing).setFiles(file);
  await expect(page.getByText('Added “Essay 3”')).toBeVisible();
});

test('shares a PDF with its pages and the ink on them', async ({ page }) => {
  await openEmptyDraft(page);
  const choosing = page.waitForEvent('filechooser');
  await addFiles(page, 'Upload PDF');
  const buffer = createPdf([['Problem 1']]);
  await (await choosing).setFiles({ name: 'Worksheet.pdf', mimeType: 'application/pdf', buffer });
  await expect(tab(page, 'Worksheet')).toHaveAttribute('aria-selected', 'true');
  // The tab is there before the page, which shows by the first letter of its heading.
  await expectInk(page, { x: 387, y: 217 });
  await drawWithPen(page, STROKE);
  await expectInk(page, ON_STROKE);
  await expectSavedElements(page, 2);

  const { filename, bytes, entries } = await shareFromMenu(page, 'Worksheet');
  expect(filename).toBe('Worksheet.innki');
  expect(Object.keys(entries)).toContain('files/Worksheet.pdf');
  expect(Object.keys(entries)).toContain('documents/Worksheet.md');
  expect(Object.keys(entries)).toContain('documents/Worksheet.png');

  await dropFile(page, page.locator('main'), { name: filename, type: INNKI_TYPE, bytes });
  await expect(page.getByText('Added “Worksheet 2”')).toBeVisible();
  await expect(tab(page, 'Worksheet 2')).toHaveAttribute('aria-selected', 'true');
  await expectInk(page, ON_STROKE);
});

test('hands the file to the system where that is possible', async ({ page }) => {
  await openEmptyDraft(page);
  await page.evaluate(() => {
    const replace = (name: string, value: unknown) =>
      Object.defineProperty(navigator, name, { configurable: true, value });
    replace('canShare', ({ files }: ShareData) => Boolean(files?.length));
    replace('share', async ({ files = [] }: ShareData) => {
      document.title = files.map(({ name, size }) => `${name}: ${size > 100}`).join();
    });
  });
  await row(page, 'Untitled').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Share as file' }).click();
  await expect(page.getByText('Shared “Untitled.innki”')).toBeVisible();
  await expect(page).toHaveTitle('Untitled.innki: true');
});

test('opens a file that the system hands to the installed app', async ({
  page,
  request,
  baseURL,
}) => {
  const text = { type: 'text', author: 'user', text: 'Hello', fontSize: 18, color: 'ink.default' };
  const bytes = innkiFile({ title: 'From OS' }, { element: text });
  await page.addInitScript(
    ({ base64, type }) => {
      const data = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
      const getFile = async () => new File([data], 'From OS.innki', { type });
      const setConsumer = (consumer: (launch: object) => void) =>
        consumer({ files: [{ getFile }] });
      Object.defineProperty(window, 'launchQueue', { value: { setConsumer } });
    },
    { base64: Buffer.from(bytes).toString('base64'), type: INNKI_TYPE },
  );
  await page.goto('./');
  await expect(page.getByText('Added “From OS”')).toBeVisible();
  await expect(tab(page, 'From OS')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Hello')).toBeVisible();

  const address = await page.locator('link[rel=manifest]').getAttribute('href');
  const manifest = await (await request.get(new URL(address ?? '', baseURL).href)).json();
  expect(manifest.file_handlers).toEqual([{ action: './', accept: { [INNKI_TYPE]: ['.innki'] } }]);
});

test('refuses a file that is broken or has a false PDF in it', async ({ page }) => {
  await openEmptyDraft(page);
  const main = page.locator('main');
  await dropFile(page, main, { name: 'broken.innki', bytes: strToU8('not a zip at all') });
  await expect(page.getByText('“broken.innki” could not be opened')).toBeVisible();
  await expect(page.getByText('not a valid InnKI file')).toBeVisible();

  // It looks like a PDF, and only the PDF reader finds out that it is none.
  const path = 'files/false.pdf';
  const bytes = innkiFile(
    { title: 'False PDF', kind: 'pdf', assetId: path, pageCount: 1 },
    { element: { type: 'pdf-page', author: 'user', assetId: path, pageNumber: 1 } },
    { [path]: '%PDF-1.4\n1 0 obj\nnot actually valid pdf streams\nendobj\n%%EOF\n' },
  );
  await dropFile(page, main, { name: 'false.innki', bytes });
  await expect(page.getByText('“false.innki” could not be opened')).toBeVisible();
  await expect(page.getByText('PDF in this file is invalid')).toBeVisible();
  await expect(row(page, 'False PDF')).toHaveCount(0);
});

test('neither runs scripts from a file nor loads anything for it', async ({ page }) => {
  const requests: string[] = [];
  await page.route('https://evil.example/**', (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  await openEmptyDraft(page);

  const attack = (number: number) =>
    `<img src="https://evil.example/${number}" onerror="window.attacked=true">`;
  const markdown = `<script>window.attacked=true</script>\n![](https://evil.example/pixel.png)`;
  const bytes = innkiFile(
    { title: attack(1) },
    {
      element: { type: 'block', author: 'ai', data: { kind: 'markdown', markdown } },
      thread: [{ id: 'm', role: 'assistant', text: attack(2), createdAt: '2026-12-23T00:00:00Z' }],
    },
  );
  await dropFile(page, page.locator('main'), { name: 'attack.innki', bytes });
  await expect(page.getByText('<script>window.attacked=true</script>')).toBeVisible();
  expect(await page.evaluate(() => 'attacked' in window)).toBe(false);
  expect(requests).toEqual([]);
});
