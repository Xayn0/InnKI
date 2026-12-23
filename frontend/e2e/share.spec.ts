/**
 * Sharing canvases and folders as `.innki` files, opening them via drop, menu, picker and PWA file
 * handlers, inspecting the readable Markdown/HTML/PNG exports, and rejecting hostile files.
 */
import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { run, stubAgent } from './support/agentApi.ts';
import { block, expectInk, expectSavedElements, openEmptyDraft, tab } from './support/app.ts';
import { createPdf } from './support/createPdf.ts';
import { besideName, expectRows, openLibrary, row, type Library } from './support/explorer.ts';
import { drawWithPen, line } from './support/input.ts';
import { test } from './support/test.ts';

const STROKE = line({ x: 420, y: 380 }, { x: 560, y: 380 });
const ON_STROKE = { x: 490, y: 380 };

const LIBRARY: Library = [
  'Algebra/',
  ['Proofs/', ['Induction'], 'Groups'],
  'Physics/',
  'Essay',
  'Notes',
];

async function downloadBuffer(page: Page, trigger: () => Promise<void>) {
  const downloading = page.waitForEvent('download');
  await trigger();
  const download = await downloading;
  const bytes = await readFile(await download.path());
  return { filename: download.suggestedFilename(), bytes };
}

async function dispatchFileDrop(
  page: Page,
  target: ReturnType<Page['locator']>,
  file: { name: string; mimeType: string; bytes: Uint8Array },
  point?: { x: number; y: number },
): Promise<void> {
  const transfer = await page.evaluateHandle(
    ({ base64, name, mimeType }) => {
      const binary = atob(base64);
      const data = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) data[i] = binary.charCodeAt(i);
      const dt = new DataTransfer();
      dt.items.add(new File([data], name, { type: mimeType }));
      return dt;
    },
    {
      base64: Buffer.from(file.bytes).toString('base64'),
      name: file.name,
      mimeType: file.mimeType,
    },
  );
  const event = point
    ? { dataTransfer: transfer, clientX: point.x, clientY: point.y }
    : { dataTransfer: transfer };
  await target.dispatchEvent('dragover', event);
  await target.dispatchEvent('drop', event);
}

test('shares a draft with ink, AI content and chat as .innki with readable MD, HTML and PNGs', async ({
  page,
}) => {
  await stubAgent(page, () => run('Every subset has $2^n$ choices.'));
  await page.goto('./');
  await expect(block(page, 'All subsets of S')).toBeVisible();

  // Add a private folder and document that must NEVER appear in the shared file.
  await page.getByRole('button', { name: 'New folder' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Private Journal');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Private Journal')).toBeVisible();

  // Add a fresh user stroke and an assistant conversation to "Subsets of S".
  await row(page, 'Subsets of S').click();
  await drawWithPen(page, STROKE);
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await page.getByRole('textbox', { name: 'Ask the assistant' }).fill('Explain the formula');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Every subset has')).toBeVisible();

  // Below 1280px opening the assistant hides the sidebar, so reopen it first.
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  // Share via explorer context menu.
  const { filename, bytes } = await downloadBuffer(page, async () => {
    await row(page, 'Subsets of S').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Share as file' }).click();
  });
  expect(filename).toBe('Subsets of S.innki');
  await expect(page.getByText('Saved “Subsets of S.innki”')).toBeVisible();

  const entries = unzipSync(new Uint8Array(bytes));
  const paths = Object.keys(entries);
  expect(paths).toContain('README.txt');
  expect(paths).toContain('innki/library.json');
  expect(paths).toContain('documents/Subsets of S.html');
  expect(paths).toContain('documents/Subsets of S.md');
  expect(paths).toContain('documents/Subsets of S.png');
  expect(paths).toContain('documents/Subsets of S - ai.png');
  expect(paths).not.toContain('account.json');

  // Verify privacy: nothing about the private folder or save marks leaked anywhere.
  const textEntries = paths
    .filter((p) => !p.endsWith('.png'))
    .map((p) => strFromU8(entries[p] ?? new Uint8Array()))
    .join('\n');
  expect(textEntries).not.toContain('Private Journal');
  expect(textEntries).not.toContain('"saves"');

  // Verify Markdown content for people and AI agents.
  const md = strFromU8(entries['documents/Subsets of S.md'] ?? new Uint8Array());
  expect(md).toContain('# Subsets of S');
  expect(md).toContain('- Kind: draft');
  expect(md).toContain('InnKI 1.1');
  expect(md).toContain('### 1. handwriting');
  expect(md).toContain('- Author: user');
  expect(md).toContain('- Author: ai');
  expect(md).toContain('Explain the formula');
  expect(md).toContain('Subsets%20of%20S.png');
  expect(md).toContain('Subsets%20of%20S%20-%20ai.png');

  // Verify HTML has strict CSP and links to Markdown & PNGs.
  const html = strFromU8(entries['documents/Subsets of S.html'] ?? new Uint8Array());
  expect(html).toContain("default-src 'none'");
  expect(html).toContain('Subsets%20of%20S.md');

  // Verify both PNGs are real PNG images and the AI-highlighted PNG visibly differs from normal.
  const normalPng = entries['documents/Subsets of S.png']!;
  const aiPng = entries['documents/Subsets of S - ai.png']!;
  expect(Array.from(normalPng.slice(0, 8))).toEqual([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);
  expect(Array.from(aiPng.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(Buffer.from(aiPng).equals(Buffer.from(normalPng))).toBe(false);

  // Also share via Command Palette for the open document.
  const paletteDownload = await downloadBuffer(page, async () => {
    await page.keyboard.press('Control+k');
    await page.getByPlaceholder('Search commands').fill('Share as file');
    await page.getByRole('option', { name: 'Share as file' }).click();
  });
  expect(paletteDownload.filename).toBe('Subsets of S.innki');
});

test('shares a folder and multiple selected items, and drops them into folders or onto the canvas', async ({
  page,
}) => {
  await openLibrary(page, LIBRARY);

  // Share the "Algebra" folder.
  const folderShare = await downloadBuffer(page, async () => {
    await row(page, 'Algebra').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Share as file' }).click();
  });
  expect(folderShare.filename).toBe('Algebra.innki');
  const folderArchive = unzipSync(new Uint8Array(folderShare.bytes));
  const folderLib = strFromU8(folderArchive['innki/library.json'] ?? new Uint8Array());
  expect(folderLib).toContain('Induction');
  expect(folderLib).toContain('Groups');
  expect(folderLib).not.toContain('Physics');
  expect(folderLib).not.toContain('Essay');

  // Drop "Algebra.innki" directly onto the "Physics" folder in the explorer.
  const physicsPoint = await besideName(page, 'Physics');
  await dispatchFileDrop(
    page,
    row(page, 'Physics'),
    { name: 'Algebra.innki', mimeType: 'application/vnd.innki+zip', bytes: folderShare.bytes },
    physicsPoint,
  );
  await expect(page.getByText('Added “Algebra” (2 documents) to “Physics”')).toBeVisible();
  await expect(row(page, 'Physics')).toHaveAttribute('aria-expanded', 'true');
  // Original top-level Algebra stays untouched while the imported copy lives inside Physics.
  await expect(page.locator('[role=treeitem][aria-label="Algebra"]')).toHaveCount(2);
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

  // Select Essay and Notes and share them together as one .innki file.
  await row(page, 'Essay').click();
  await row(page, 'Notes').click({ modifiers: ['Control'] });
  const multiShare = await downloadBuffer(page, async () => {
    await row(page, 'Notes').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Share as file' }).click();
  });
  expect(multiShare.filename).toBe('InnKI (2 items).innki');
  const multiLib = strFromU8(
    unzipSync(new Uint8Array(multiShare.bytes))['innki/library.json'] ?? new Uint8Array(),
  );
  expect(multiLib).toContain('Essay');
  expect(multiLib).toContain('Notes');
  expect(multiLib).not.toContain('Physics');

  // Select only Essay, share it, close sidebar, and drop it anywhere on the app canvas!
  await row(page, 'Essay').click();
  const singleShare = await downloadBuffer(page, async () => {
    await row(page, 'Essay').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Share as file' }).click();
  });
  expect(singleShare.filename).toBe('Essay.innki');

  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  await dispatchFileDrop(page, page.locator('main'), {
    name: 'Essay.innki',
    mimeType: 'application/vnd.innki+zip',
    bytes: singleShare.bytes,
  });
  // Existing Essay at top level is never replaced; the opened copy becomes "Essay 2".
  await expect(page.getByText('Added “Essay 2”')).toBeVisible();
  await expect(tab(page, 'Essay 2')).toHaveAttribute('aria-selected', 'true');

  // Also test "Open file" button in the sidebar header.
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open file' }).click();
  await (
    await choosing
  ).setFiles({
    name: 'Essay.innki',
    mimeType: 'application/vnd.innki+zip',
    buffer: Buffer.from(singleShare.bytes),
  });
  await expect(page.getByText('Added “Essay 3”')).toBeVisible();
});

test('shares an annotated PDF and opens it again with its pages and ink intact', async ({
  page,
}) => {
  await openEmptyDraft(page);
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload PDF' }).click();
  await (
    await choosing
  ).setFiles({
    name: 'Worksheet.pdf',
    mimeType: 'application/pdf',
    buffer: createPdf([['Problem 1']]),
  });
  await expect(tab(page, 'Worksheet')).toHaveAttribute('aria-selected', 'true');
  await drawWithPen(page, STROKE);
  await expectInk(page, ON_STROKE);
  await expectSavedElements(page, 2);

  const { filename, bytes } = await downloadBuffer(page, async () => {
    await row(page, 'Worksheet').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Share as file' }).click();
  });
  expect(filename).toBe('Worksheet.innki');
  const entries = unzipSync(new Uint8Array(bytes));
  expect(Object.keys(entries)).toContain('files/Worksheet.pdf');
  expect(Object.keys(entries)).toContain('documents/Worksheet.md');
  expect(Object.keys(entries)).toContain('documents/Worksheet.png');

  await dispatchFileDrop(page, page.locator('main'), {
    name: 'Worksheet.innki',
    mimeType: 'application/vnd.innki+zip',
    bytes,
  });
  await expect(page.getByText('Added “Worksheet 2”')).toBeVisible();
  await expect(tab(page, 'Worksheet 2')).toHaveAttribute('aria-selected', 'true');
  await expectInk(page, ON_STROKE);
});

test('uses the system share sheet when navigator.canShare supports files', async ({ page }) => {
  await openEmptyDraft(page);
  await page.evaluate(() => {
    const shared: Array<{ name: string; size: number }> = [];
    (window as unknown as Record<string, unknown>).__shared = shared;
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      value: (data: ShareData) => Boolean(data.files && data.files.length > 0),
    });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: ShareData) => {
        for (const file of data.files ?? []) shared.push({ name: file.name, size: file.size });
      },
    });
  });

  await row(page, 'Untitled').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Share as file' }).click();
  await expect(page.getByText('Shared “Untitled.innki”')).toBeVisible();
  const shared = await page.evaluate(
    () => (window as unknown as Record<string, Array<{ name: string; size: number }>>).__shared,
  );
  expect(shared).toHaveLength(1);
  expect(shared?.[0]?.name).toBe('Untitled.innki');
  expect(shared?.[0]?.size).toBeGreaterThan(100);
});

test('registers .innki file_handlers in the PWA manifest and opens files via launchQueue', async ({
  page,
  request,
  baseURL,
}) => {
  // Prepare a valid .innki archive.
  const archive = zipSync({
    'innki/library.json': strToU8(
      JSON.stringify({
        format: 'innki',
        version: 1,
        folders: [],
        documents: [
          {
            id: 'launched-1',
            folderId: null,
            kind: 'draft',
            title: 'From OS',
            createdAt: '2026-12-23T00:00:00Z',
            updatedAt: '2026-12-23T00:00:00Z',
          },
        ],
        files: [],
      }),
    ),
    'innki/launched-1.json': strToU8(
      JSON.stringify({
        scene: {
          version: 1,
          paper: 'dots',
          elements: {
            t1: {
              id: 't1',
              type: 'text',
              author: 'user',
              createdAt: 0,
              x: 40,
              y: 40,
              width: 200,
              height: 30,
              text: 'Opened from file handler',
              fontSize: 18,
              color: 'ink.default',
            },
          },
          order: ['t1'],
        },
        camera: null,
        thread: [],
      }),
    ),
  });

  await page.addInitScript((base64) => {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    Object.defineProperty(window, 'launchQueue', {
      configurable: true,
      value: {
        setConsumer(
          consumer: (params: { files: Array<{ getFile: () => Promise<File> }> }) => void,
        ) {
          consumer({
            files: [
              {
                getFile: async () =>
                  new File([bytes], 'From OS.innki', { type: 'application/vnd.innki+zip' }),
              },
            ],
          });
        },
      },
    });
  }, Buffer.from(archive).toString('base64'));

  await page.goto('./');
  await expect(page.getByText('Added “From OS”')).toBeVisible();
  await expect(tab(page, 'From OS')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Opened from file handler')).toBeVisible();

  // Verify manifest.webmanifest includes file_handlers for .innki.
  const link = await page.locator('link[rel=manifest]').getAttribute('href');
  const manifest = await (await request.get(new URL(link ?? '', baseURL).href)).json();
  expect(manifest.file_handlers).toEqual([
    {
      action: './',
      accept: { 'application/vnd.innki+zip': ['.innki'] },
    },
  ]);
});

test('rejects hostile .innki files (false PDF, broken ZIP) and blocks scripts/external requests', async ({
  page,
}) => {
  const externalRequests: string[] = [];
  await page.route('https://evil.example/**', (route) => {
    externalRequests.push(route.request().url());
    return route.abort();
  });

  await openEmptyDraft(page);

  // 1. Broken non-ZIP .innki file.
  await dispatchFileDrop(page, page.locator('main'), {
    name: 'broken.innki',
    mimeType: 'application/vnd.innki+zip',
    bytes: strToU8('not a zip at all'),
  });
  await expect(page.getByText('“broken.innki” could not be opened')).toBeVisible();
  await expect(page.getByText('not a valid InnKI file')).toBeVisible();

  // 2. False PDF inside .innki (passes magic header check, fails real pdf.js parsing!).
  const falsePdfArchive = zipSync({
    'innki/library.json': strToU8(
      JSON.stringify({
        format: 'innki',
        version: 1,
        folders: [],
        documents: [
          {
            id: 'bad-pdf',
            folderId: null,
            kind: 'pdf',
            title: 'False PDF',
            assetId: 'a1',
            pageCount: 1,
            createdAt: '2026-12-23T00:00:00Z',
            updatedAt: '2026-12-23T00:00:00Z',
          },
        ],
        files: [{ id: 'a1', path: 'files/false.pdf', contentType: 'application/pdf' }],
      }),
    ),
    'innki/bad-pdf.json': strToU8(
      JSON.stringify({
        scene: {
          version: 1,
          paper: 'blank',
          elements: {
            p1: {
              id: 'p1',
              type: 'pdf-page',
              author: 'user',
              createdAt: 0,
              x: 0,
              y: 0,
              width: 600,
              height: 800,
              assetId: 'a1',
              pageNumber: 1,
              locked: true,
            },
          },
          order: ['p1'],
        },
        camera: null,
        thread: [],
      }),
    ),
    'files/false.pdf': strToU8(
      '%PDF-1.4\n1 0 obj\nnot actually valid pdf streams\nendobj\n%%EOF\n',
    ),
  });
  await dispatchFileDrop(page, page.locator('main'), {
    name: 'false-pdf.innki',
    mimeType: 'application/vnd.innki+zip',
    bytes: falsePdfArchive,
  });
  await expect(page.getByText('“false-pdf.innki” could not be opened')).toBeVisible();
  await expect(page.getByText('PDF in this file is invalid')).toBeVisible();
  await expect(row(page, 'False PDF')).toHaveCount(0);

  // 3. Shared file with XSS payloads and external image links must never run scripts or fetch.
  const xssArchive = zipSync({
    'innki/library.json': strToU8(
      JSON.stringify({
        format: 'innki',
        version: 1,
        folders: [],
        documents: [
          {
            id: 'xss-doc',
            folderId: null,
            kind: 'draft',
            title: '<img src=x onerror="window.__xss=1">',
            createdAt: '2026-12-23T00:00:00Z',
            updatedAt: '2026-12-23T00:00:00Z',
          },
        ],
        files: [],
      }),
    ),
    'innki/xss-doc.json': strToU8(
      JSON.stringify({
        scene: {
          version: 1,
          paper: 'dots',
          elements: {
            b1: {
              id: 'b1',
              type: 'block',
              author: 'ai',
              createdAt: 0,
              x: 50,
              y: 50,
              width: 300,
              height: 120,
              data: {
                kind: 'markdown',
                markdown:
                  '<script>window.__xss=2</script>\n![tracker](https://evil.example/pixel.png)',
              },
            },
          },
          order: ['b1'],
        },
        camera: null,
        thread: [
          {
            id: 'm1',
            role: 'assistant',
            text: '<img src="https://evil.example/chat.png" onerror="window.__xss=3">',
            createdAt: '2026-12-23T00:00:00Z',
          },
        ],
      }),
    ),
  });
  await dispatchFileDrop(page, page.locator('main'), {
    name: 'xss.innki',
    mimeType: 'application/vnd.innki+zip',
    bytes: xssArchive,
  });
  await expect(page.getByText('<script>window.__xss=2</script>')).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as Record<string, unknown>).__xss),
  ).toBeUndefined();
  expect(externalRequests).toEqual([]);
});
