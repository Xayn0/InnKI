/** Importing files from OneNote, with the real parser and files that OneNote has written. */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import { openEmptyDraft, tab } from './support/app.ts';
import { addFiles, row } from './support/explorer.ts';
import { dropFile } from './support/files.ts';
import { drawWithPen, line } from './support/input.ts';
import { test } from './support/test.ts';

/** See its README. */
const FIXTURES = fileURLToPath(new URL('fixtures/onenote/', import.meta.url));

function importDialog(page: Page) {
  return page.getByRole('dialog', { name: 'Import from OneNote' });
}

test('is offered in the sidebar, the menu of a folder and the command palette', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await openEmptyDraft(page);

  await addFiles(page, 'Import from OneNote');
  await expect(importDialog(page)).toContainText('File → Export');
  await expect(importDialog(page)).toContainText('Export notebook');
  await expect(importDialog(page)).toContainText('Upload PDF');
  await importDialog(page).getByRole('button', { name: 'Close' }).first().click();
  await expect(importDialog(page)).toBeHidden();

  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Search commands').fill('OneNote');
  await page.getByRole('option', { name: 'Import from OneNote' }).click();
  await expect(importDialog(page)).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'New folder' }).click();
  await expect(page.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await page.keyboard.press('Enter');
  await row(page, 'New folder').hover();
  await page.getByRole('button', { name: 'More for New folder' }).click();
  await page.getByRole('menuitem', { name: 'Import from OneNote here' }).click();
  await expect(importDialog(page)).toBeVisible();

  // The parser is large, so it is loaded with the first import.
  expect(requests.filter((address) => address.includes('/onenote/'))).toEqual([]);
});

test('imports a section with ink, text, a table and a picture, to go on writing', async ({
  page,
}) => {
  await openEmptyDraft(page);
  await addFiles(page, 'Import from OneNote');
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose OneNote file…' }).click();
  await (await choosing).setFiles(`${FIXTURES}onenote_desktop.one`);

  await expect(page.getByText('Imported 3 pages.')).toBeVisible({ timeout: 20_000 });
  await expect(importDialog(page)).toBeHidden();
  for (const name of ['onenote_desktop', 'Test', 'Another page', 'Page 3']) {
    await expect(row(page, name)).toBeVisible();
  }
  await expect(tab(page, 'Test')).toHaveAttribute('aria-selected', 'true');

  const imported = await readStoredElements(page);
  const countOf = (type: string) => imported.filter((element) => element.type === type).length;
  expect(countOf('stroke')).toBe(11);
  expect(countOf('image')).toBe(1);
  expect(countOf('block')).toBeGreaterThan(0);
  expect(countOf('text')).toBeGreaterThan(0);
  expect(imported.every(({ x, y }) => x >= 0 && y >= 0)).toBe(true);
  expect(imported.some(({ simulatePressure }) => simulatePressure === false)).toBe(true);

  await drawWithPen(page, line({ x: 520, y: 420 }, { x: 660, y: 420 }));
  const readCount = async () => (await readStoredElements(page)).length;
  await expect.poll(readCount).toBe(imported.length + 1);
  await page.reload();
  await expect(tab(page, 'Test')).toBeVisible();
  expect(await readCount()).toBe(imported.length + 1);
});

test('imports a notebook from the web that is dropped onto the app', async ({ page }) => {
  await openEmptyDraft(page);
  const handwriting = new Uint8Array(await readFile(`${FIXTURES}ink.one`));
  const bytes = zipSync({
    'Web Notebook/Handwriting.one': handwriting,
    'Web Notebook/Algebra/Rings.one': handwriting,
    'Web Notebook/Broken.one': strToU8('broken'),
  });
  await dropFile(page, page.locator('main'), { name: 'Web Notebook.zip', bytes });
  await expect(page.getByText('Imported 2 pages.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('1 damaged section could not be read.')).toBeVisible();
  await expect(tab(page, 'Testing…')).toHaveAttribute('aria-selected', 'true');
  for (const name of ['Web Notebook', 'Algebra', 'Rings', 'Handwriting']) {
    await expect(row(page, name).first()).toBeVisible();
  }
  const strokes = (await readStoredElements(page)).filter(({ type }) => type === 'stroke');
  expect(strokes).toHaveLength(2 * 34);
});

test('says so when there is nothing to read in a file', async ({ page }) => {
  await openEmptyDraft(page);
  const bytes = strToU8('definitely not from OneNote');
  await dropFile(page, page.locator('main'), { name: 'damaged.one', bytes });
  await expect(page.getByText('No pages could be imported')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('application', { name: 'Canvas' })).toBeVisible();
});

interface StoredElement {
  type: string;
  x: number;
  y: number;
  simulatePressure?: boolean;
}

/** The elements of all documents in this browser. */
function readStoredElements(page: Page): Promise<StoredElement[]> {
  return page.evaluate(async () => {
    const settle = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const database = await settle(indexedDB.open('innki'));
    const documents = await settle<
      Array<{ content: { scene: { elements: Record<string, StoredElement> } } }>
    >(database.transaction('contents').objectStore('contents').getAll());
    database.close();
    return documents.flatMap(({ content }) => Object.values(content.scene.elements));
  });
}
