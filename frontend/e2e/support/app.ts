/** What the tests do with the app, and what they see of it. */
import { expect, type Locator, type Page } from '@playwright/test';
import type { Point } from './input.ts';

/** The notebook that the tests work in, unless they are about notebooks. */
export const NOTEBOOK = 'Notebook';

/** Opens the app for the first time and creates a notebook with an empty draft. */
export async function openEmptyDraft(page: Page): Promise<void> {
  await page.goto('./');
  await createNotebook(page, NOTEBOOK);
  await page.getByRole('main').getByRole('button', { name: 'New draft' }).last().click();
  await expect(tab(page, 'Untitled')).toBeVisible();
  await expect(tool(page, 'Undo')).toBeDisabled();
}

/** From the dashboard. */
export async function createNotebook(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'New notebook' }).click();
  await page.getByRole('textbox', { name: 'Name of the notebook' }).fill(name);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Start with a blank page' })).toBeVisible();
}

/** From the dashboard. */
export async function openNotebook(page: Page, name = NOTEBOOK): Promise<void> {
  await page
    .getByRole('listitem')
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();
  await expect(page.getByRole('region', { name: /ditor$/ }).first()).toBeVisible();
}

/** Creates a draft in the focused editor and waits until it can be drawn on. */
export async function createDraft(page: Page, expectedTitle: string): Promise<void> {
  await page.getByRole('button', { name: 'New draft' }).first().click();
  await expect(tab(page, expectedTitle)).toHaveAttribute('aria-selected', 'true');
  // The canvas of the new draft starts without a history.
  await expect(tool(page, 'Undo')).toBeDisabled();
}

export function tab(page: Page, title: string): Locator {
  return page.getByRole('tab', { name: title, exact: true });
}

/** A tool or an action in the toolbar of the canvas. */
export function tool(page: Page, name: string): Locator {
  return page.getByRole('toolbar', { name: 'Drawing tools' }).getByRole('button', { name });
}

/** Something on the canvas that is rendered as HTML, such as an answer of the assistant. */
export function block(page: Page, text: string): Locator {
  return page.locator('[data-element-id]', { hasText: text });
}

/** Expects ink around a point, or none. It looks at the screen, as a user would. */
export async function expectInk(page: Page, at: Point, expected = true): Promise<void> {
  const message = `${expected ? 'ink' : 'no ink'} at ${at.x}, ${at.y}`;
  await expect.poll(() => hasInk(page, at), { message }).toBe(expected);
}

/** Lines end up a pixel or two beside the path of the pen, because they are smoothed. */
const REACH = 6;

async function hasInk(page: Page, { x, y }: Point): Promise<boolean> {
  const clip = { x: x - REACH, y: y - REACH, width: 2 * REACH, height: 2 * REACH };
  const png = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    // Not an OffscreenCanvas, which not every build of WebKit has.
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D canvas');
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    // Ink is almost black. The dots of the paper are light gray.
    return pixels.some((value, index) => index % 4 === 0 && value < 100);
  }, png);
}

/** Waits until this browser has stored that many strokes, pages and blocks in all documents. */
export async function expectSavedElements(page: Page, count: number): Promise<void> {
  const readCount = () =>
    page.evaluate(async () => {
      const settle = <T>(request: IDBRequest<T>) =>
        new Promise<T>((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const database = await settle(indexedDB.open('innki'));
      const contents = (await settle(
        database.transaction('contents').objectStore('contents').getAll(),
      )) as Array<{ content: { scene: { order: string[] } } }>;
      database.close();
      return contents.reduce((sum, { content }) => sum + content.scene.order.length, 0);
    });
  await expect.poll(readCount, { message: 'stored elements' }).toBe(count);
}
