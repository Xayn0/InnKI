/**
 * End-to-end tests for client-side OneNote import (.one, .zip, dialog, command palette, explorer
 * menu, drag-and-drop, lazy WASM loading, non-negative paper placement, and corrupt file handling).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';
import { zipSync } from 'fflate';
import { openEmptyDraft, tab } from './support/app.ts';
import { drawWithPen, line } from './support/input.ts';
import { test } from './support/test.ts';

const FIXTURES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/onenote');
const ONENOTE_DESKTOP_PATH = path.join(FIXTURES_DIR, 'onenote_desktop.one');
const INK_SAMPLE_PATH = path.join(FIXTURES_DIR, 'ink.one');

test('does not load OneNote WebAssembly until the user imports from OneNote', async ({ page }) => {
  const onenoteRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/onenote/')) onenoteRequests.push(request.url());
  });

  await openEmptyDraft(page);
  expect(onenoteRequests).toEqual([]);
});

test('opens the Import from OneNote dialog from the sidebar, folder menu, and command palette', async ({
  page,
}) => {
  await openEmptyDraft(page);

  // 1. Explorer sidebar toolbar button next to Upload PDF.
  await page.getByRole('button', { name: 'Import from OneNote' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import from OneNote' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('File → Export');
  await expect(dialog).toContainText('Export notebook');
  await expect(dialog).toContainText('Upload PDF');
  await dialog.getByRole('button', { name: 'Close' }).first().click();
  await expect(dialog).toBeHidden();

  // 2. Command palette (Ctrl+K).
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Search commands').fill('OneNote');
  await page.getByRole('option', { name: 'Import from OneNote' }).click();
  await expect(page.getByRole('dialog', { name: 'Import from OneNote' })).toBeVisible();
  await page.keyboard.press('Escape');

  // 3. Folder "More" menu next to Upload PDF here.
  await page.getByRole('button', { name: 'New folder' }).click();
  await page.getByRole('textbox', { name: 'Name' }).press('Enter');
  const folderRow = page.getByRole('treeitem', { name: 'New folder' });
  await folderRow.hover();
  await page.getByRole('button', { name: 'More for New folder' }).click();
  await page.getByRole('menuitem', { name: 'Import from OneNote here' }).click();
  await expect(page.getByRole('dialog', { name: 'Import from OneNote' })).toBeVisible();
});

test('imports a real .one file with editable ink, tables, text, and images, and persists on reload', async ({
  page,
}) => {
  await openEmptyDraft(page);

  await page.getByRole('button', { name: 'Import from OneNote' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose OneNote file…' }).click();
  await (await chooser).setFiles(ONENOTE_DESKTOP_PATH);

  // Section becomes a folder, pages become drafts with their titles, first draft opens.
  await expect(page.getByText('Imported 3 pages.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('treeitem', { name: 'onenote_desktop' })).toBeVisible();
  await expect(page.getByRole('treeitem', { name: 'Test', exact: true })).toBeVisible();
  await expect(page.getByRole('treeitem', { name: 'Another page' })).toBeVisible();
  await expect(page.getByRole('treeitem', { name: 'Page 3' })).toBeVisible();
  await expect(tab(page, 'Test')).toHaveAttribute('aria-selected', 'true');

  // Verify stored elements have real pressure-bearing strokes and zero negative coordinates.
  const stats = await readStoredSceneStats(page);
  expect(stats.strokeCount).toBeGreaterThanOrEqual(11);
  expect(stats.minX).toBeGreaterThanOrEqual(0);
  expect(stats.minY).toBeGreaterThanOrEqual(0);
  expect(stats.hasRealPressure).toBe(true);

  // User can keep writing directly on the imported draft and reload without losing work.
  const beforeCount = stats.totalElements;
  await drawWithPen(page, line({ x: 520, y: 420 }, { x: 660, y: 420 }));
  await expect
    .poll(async () => (await readStoredSceneStats(page)).totalElements)
    .toBe(beforeCount + 1);

  await page.reload();
  await expect(tab(page, 'Test')).toBeVisible();
  expect((await readStoredSceneStats(page)).totalElements).toBe(beforeCount + 1);
});

test('accepts a dropped OneNote web .zip export onto the app window', async ({ page }) => {
  await openEmptyDraft(page);

  const inkBytes = new Uint8Array(fs.readFileSync(INK_SAMPLE_PATH));
  const zipBytes = zipSync({ 'Web Notebook/Handwriting.one': inkBytes });

  await dropFileOnWindow(page, 'Web Notebook.zip', 'application/zip', zipBytes);

  await expect(page.getByText('Imported 1 page.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('treeitem', { name: 'Web Notebook' })).toBeVisible();
  await expect(page.getByRole('treeitem', { name: 'Handwriting' })).toBeVisible();
  await expect(tab(page, 'Testing…')).toHaveAttribute('aria-selected', 'true');

  const stats = await readStoredSceneStats(page);
  expect(stats.strokeCount).toBeGreaterThanOrEqual(30);
  expect(stats.minX).toBeGreaterThanOrEqual(0);
  expect(stats.minY).toBeGreaterThanOrEqual(0);
});

test('refuses a corrupt .one file without crashing the app', async ({ page }) => {
  await openEmptyDraft(page);

  await dropFileOnWindow(
    page,
    'damaged.one',
    'application/octet-stream',
    new TextEncoder().encode('definitely not a valid OneNote file'),
  );

  await expect(page.getByText('No pages could be imported')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('application', { name: 'Canvas' })).toBeVisible();
});

async function dropFileOnWindow(
  page: Page,
  name: string,
  mimeType: string,
  bytes: Uint8Array,
): Promise<void> {
  await page.evaluate(
    ({ fileName, type, data }) => {
      const file = new File([new Uint8Array(data)], fileName, { type });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      window.dispatchEvent(
        new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
      );
    },
    { fileName: name, type: mimeType, data: [...bytes] },
  );
}

async function readStoredSceneStats(page: Page) {
  return page.evaluate(async () => {
    const settle = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const database = await settle(indexedDB.open('innki'));
    const contents = (await settle(
      database.transaction('contents').objectStore('contents').getAll(),
    )) as Array<{
      content: {
        scene: {
          elements: Record<
            string,
            { type: string; x: number; y: number; simulatePressure?: boolean; points?: number[] }
          >;
          order: string[];
        };
      };
    }>;
    database.close();

    let totalElements = 0;
    let strokeCount = 0;
    let minX = Infinity;
    let minY = Infinity;
    let hasRealPressure = false;

    for (const row of contents) {
      const { elements, order } = row.content.scene;
      totalElements += order.length;
      for (const id of order) {
        const el = elements[id];
        if (!el) continue;
        if (el.x < minX) minX = el.x;
        if (el.y < minY) minY = el.y;
        if (el.type === 'stroke') {
          strokeCount += 1;
          if (el.simulatePressure === false) hasRealPressure = true;
        }
      }
    }
    return { totalElements, strokeCount, minX, minY, hasRealPressure };
  });
}
