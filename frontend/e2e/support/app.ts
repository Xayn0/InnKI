import { expect, type Locator, type Page } from '@playwright/test';
import type { Point } from './input.ts';

export const NOTEBOOK = 'Notebook';

export async function openEmptyDraft(page: Page): Promise<void> {
  await page.goto('./');
  await createNotebook(page, NOTEBOOK);
  await page.getByRole('main').getByRole('button', { name: 'New draft' }).last().click();
  await expect(tab(page, 'Untitled')).toBeVisible();
  await expect(tool(page, 'Undo')).toBeDisabled();
}

export async function createNotebook(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'New notebook' }).click();
  await page.getByRole('textbox', { name: 'Name of the notebook' }).fill(name);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Start with a blank page' })).toBeVisible();
}

export async function openNotebook(page: Page, name = NOTEBOOK): Promise<void> {
  await page
    .getByRole('listitem')
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();
  await expect(page.getByRole('region', { name: /ditor$/ }).first()).toBeVisible();
}

export async function createDraft(page: Page, expectedTitle: string): Promise<void> {
  await page.getByRole('button', { name: 'New draft' }).first().click();
  await expect(tab(page, expectedTitle)).toHaveAttribute('aria-selected', 'true');

  await expect(tool(page, 'Undo')).toBeDisabled();
}

export function tab(page: Page, title: string): Locator {
  return page.getByRole('tab', { name: title, exact: true });
}

export function tool(page: Page, name: string): Locator {
  return page.getByRole('toolbar', { name: 'Drawing tools' }).getByRole('button', { name });
}

export function block(page: Page, text: string): Locator {
  return page.locator('[data-element-id]', { hasText: text });
}

export async function expectInk(page: Page, at: Point, expected = true): Promise<void> {
  const message = `${expected ? 'ink' : 'no ink'} at ${at.x}, ${at.y}`;
  await expect.poll(() => hasInk(page, at), { message }).toBe(expected);
}

const REACH = 6;

async function hasInk(page: Page, { x, y }: Point): Promise<boolean> {
  const clip = { x: x - REACH, y: y - REACH, width: 2 * REACH, height: 2 * REACH };
  const png = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));

    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D canvas');
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;

    return pixels.some((value, index) => index % 4 === 0 && value < 100);
  }, png);
}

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
