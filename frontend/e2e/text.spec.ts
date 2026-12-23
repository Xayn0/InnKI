/** Typed text, and the canvas without a pointer: typing, pasting and moving with the keyboard. */
import { expect, type Page } from '@playwright/test';
import { block, createDraft, expectSavedElements, openEmptyDraft, tool } from './support/app.ts';
import { test } from './support/test.ts';

const canvas = (page: Page) => page.getByRole('application', { name: 'Canvas' });
const field = (page: Page) => page.getByRole('textbox', { name: 'Text', exact: true });

/** Pastes as Ctrl+V does, without the clipboard of the computer the tests run on. */
async function paste(page: Page, text: string): Promise<void> {
  await canvas(page).evaluate((element, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', value);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
  }, text);
}

async function startTyping(page: Page): Promise<void> {
  await tool(page, 'Text').click();
  await page.mouse.click(400, 300);
  await expect(field(page)).toBeFocused();
}

test.beforeEach(({ page }) => openEmptyDraft(page));

test('text survives a reload while it is being typed', async ({ page }) => {
  await startTyping(page);
  await page.keyboard.type('Outline');
  await page.reload();
  await expect(block(page, 'Outline')).toBeVisible();
});

test('text is saved while it is being typed, also when an old one is changed', async ({ page }) => {
  await startTyping(page);
  await page.keyboard.type('Outline');
  await expectSavedElements(page, 1);
  await page.keyboard.press('Escape');
  await page.mouse.click(410, 300);
  await page.keyboard.type(' and more');
  await page.reload();
  await expect(block(page, 'Outline and more')).toBeVisible();
});

test('one undo takes back everything typed at once, also from the open field', async ({ page }) => {
  await createDraft(page, 'Untitled 2');
  await startTyping(page);
  await page.keyboard.type('one');
  await page.keyboard.press('Enter');
  await page.keyboard.type('two');
  await expect(field(page)).toHaveValue('one\ntwo');

  await tool(page, 'Undo').click();
  await expect(field(page)).toHaveValue('');
  await expect(tool(page, 'Undo')).toBeDisabled();

  await page.keyboard.type('three');
  await page.keyboard.press('Escape');
  await expect(block(page, 'three')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-element-id]')).toHaveCount(0);
});

test('text that was emptied leaves nothing behind', async ({ page }) => {
  await createDraft(page, 'Untitled 2');
  await startTyping(page);
  await page.keyboard.type('a ');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Escape');
  await expect(tool(page, 'Undo')).toBeDisabled();
  await expectSavedElements(page, 0);
});

test('text can be written and moved with the keyboard alone', async ({ page }) => {
  await canvas(page).focus();
  for (const line of ['first', 'second']) {
    await page.keyboard.press('t');
    await page.keyboard.press('Enter');
    await expect(field(page)).toBeFocused();
    await page.keyboard.type(line);
    await page.keyboard.press('Escape');
    await expect(canvas(page)).toBeFocused();
  }
  const [first, second] = [block(page, 'first'), block(page, 'second')];
  await expect(first).toBeInViewport({ ratio: 1 });
  await expect(second).toBeInViewport({ ratio: 1 });
  const before = await boxOf(first);
  expect((await boxOf(second)).y).toBeGreaterThanOrEqual(before.y + before.height);

  await page.keyboard.press('Control+a');
  for (const key of ['ArrowRight', 'ArrowRight', 'Shift+ArrowDown']) await page.keyboard.press(key);
  await expect.poll(async () => (await boxOf(first)).x).toBe(before.x + 20);
  expect((await boxOf(first)).y).toBe(before.y + 50);

  // However often a key was pressed, it was one move.
  await page.keyboard.press('Control+z');
  await expect.poll(() => boxOf(first)).toEqual(before);
});

test('pasted text appears in view, selected, and can be recolored', async ({ page }) => {
  await canvas(page).focus();
  await paste(page, 'Show that n is even.\r\nThen find n.\r\n');
  const text = block(page, 'Show that n is even.');
  await expect(text).toBeInViewport({ ratio: 1 });
  await expect(text.locator('div')).toHaveText('Show that n is even.\nThen find n.');

  await expect(page.getByRole('toolbar', { name: 'Selection' })).toBeVisible();
  await tool(page, 'Green').click();
  await expect(text.locator('div')).toHaveAttribute('style', /--ink-green/);
  await expect(page.getByRole('toolbar', { name: 'Selection' })).toBeVisible();
});

test('keyboard focus on the canvas can be seen', async ({ page }) => {
  const outline = () => canvas(page).evaluate((element) => getComputedStyle(element).outlineStyle);
  await page.mouse.click(500, 500);
  expect(await outline()).toBe('none');
  for (let i = 0; i < 40 && (await outline()) === 'none'; i++) await page.keyboard.press('Tab');
  await expect(canvas(page)).toBeFocused();
  expect(await outline()).toBe('solid');
});

async function boxOf(locator: ReturnType<typeof block>) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('It is not on the page.');
  return box;
}
