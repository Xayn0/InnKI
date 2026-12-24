/** Selecting and moving several items in the explorer, with mouse, pen, finger and keyboard. */
import { expect, type Page } from '@playwright/test';
import { expectInk, expectSavedElements, tab } from './support/app.ts';
import { createPdf } from './support/createPdf.ts';
import {
  besideName,
  emptySpace,
  expectRows,
  expectSelected,
  explorer,
  forgetDocument,
  nameOf,
  openFolders,
  openLibrary,
  row,
  startDrag,
  type Library,
} from './support/explorer.ts';
import { drawWithFinger, drawWithPen, line, putFingerDown } from './support/input.ts';
import { test } from './support/test.ts';

const LIBRARY: Library = [
  'Algebra/',
  ['Proofs/', ['Induction'], 'Groups', 'Matrices'],
  'Physics/',
  'Essay',
  'Notes',
  'Todo',
];
const CLOSED = ['Algebra', 'Physics', 'Essay', 'Notes', 'Todo'];

/** Longer than Radix waits before a finger that rests opens the menu. */
const LONG_PRESS_MS = 900;
/** Long enough to drag, but too short for the menu. */
const SHORT_HOLD_MS = 350;

const dragLabel = (page: Page, text: string) =>
  page.locator('[aria-hidden].fixed', { hasText: text });
const dropZone = (page: Page, folder: string) => page.locator(`[data-drop-zone="${folder}"]`);
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true }).last();

test('a rectangle selects every row it touches, and Ctrl adds to the selection', async ({
  page,
}) => {
  await openLibrary(page, LIBRARY);
  await startDrag(page, await emptySpace(page), await besideName(page, 'Notes'));
  await expect(page.locator('[data-selection-rectangle]')).toBeVisible();
  await expectSelected(page, 'Notes', 'Todo');
  const essay = await besideName(page, 'Essay');
  await page.mouse.move(essay.x, essay.y);
  await expectSelected(page, 'Essay', 'Notes', 'Todo');
  const todo = await besideName(page, 'Todo');
  await page.mouse.move(todo.x, todo.y);
  await expectSelected(page, 'Todo');
  await page.mouse.up();
  await expect(page.locator('[data-selection-rectangle]')).toHaveCount(0);
  await expectSelected(page, 'Todo');

  // From the blank part of a row, which does not open the folder.
  await page.keyboard.down('Control');
  await startDrag(page, await besideName(page, 'Algebra'), await besideName(page, 'Physics'));
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expectSelected(page, 'Algebra', 'Physics', 'Todo');
  await expectRows(page, ...CLOSED);

  // Escape takes the rectangle back.
  await startDrag(page, await emptySpace(page), await besideName(page, 'Essay'));
  await expectSelected(page, 'Essay', 'Notes', 'Todo');
  await page.keyboard.press('Escape');
  await expectSelected(page, 'Algebra', 'Physics', 'Todo');
  await page.mouse.up();
  await expectSelected(page, 'Algebra', 'Physics', 'Todo');

  const empty = await emptySpace(page);
  await page.mouse.click(empty.x, empty.y);
  await expectSelected(page);
});

test('several items from different folders move together, and Undo puts each back', async ({
  page,
}) => {
  await openLibrary(page, LIBRARY);
  await openFolders(page, 'Algebra', 'Physics');
  await row(page, 'Groups').click();
  await row(page, 'Notes').click({ modifiers: ['Control'] });
  await row(page, 'Todo').click({ modifiers: ['Control'] });
  await expect(tab(page, 'Groups')).toHaveAttribute('aria-selected', 'true');

  await startDrag(page, await nameOf(page, 'Notes'), await besideName(page, 'Physics'));
  await expect(dragLabel(page, '3 items')).toContainText('to Physics');
  await expect(dropZone(page, 'Physics')).toBeVisible();
  await page.mouse.up();
  await expect(dragLabel(page, '3 items')).toHaveCount(0);
  await expect(page.getByText('Moved 3 items to “Physics”')).toBeVisible();
  const moved = [
    'Algebra',
    '  Proofs',
    '  Matrices',
    'Physics',
    '  Groups',
    '  Notes',
    '  Todo',
    'Essay',
  ];
  await expectRows(page, ...moved);
  await expectSelected(page, 'Groups', 'Notes', 'Todo');
  await page.reload();
  await expectRows(page, ...moved);

  await startDrag(page, await nameOf(page, 'Physics'), await nameOf(page, 'Proofs'));
  await page.mouse.up();
  await expect(page.getByText('Moved “Physics” to “Proofs”')).toBeVisible();
  await undo(page).click();
  await expect(page.getByText('Moved “Physics” back')).toBeVisible();

  // From two folders to the top level, and back to both.
  await row(page, 'Matrices').click();
  await row(page, 'Notes').click({ modifiers: ['Control'] });
  await startDrag(page, await nameOf(page, 'Matrices'), await emptySpace(page));
  await expect(dropZone(page, 'top-level')).toBeVisible();
  await page.mouse.up();
  await expect(page.getByText('Moved 2 items to the top level')).toBeVisible();
  await expect(row(page, 'Matrices')).toHaveAttribute('aria-level', '1');
  await undo(page).click();
  await expect(page.getByText('Moved 2 items back')).toBeVisible();
  await expect(row(page, 'Matrices')).toHaveAttribute('aria-level', '2');
  await expect(row(page, 'Notes')).toHaveAttribute('aria-level', '2');
});

test('selected rows can be grabbed anywhere, and Ctrl+Z puts them back', async ({ page }) => {
  await openLibrary(page, LIBRARY);
  await startDrag(page, await emptySpace(page), await besideName(page, 'Notes'));
  await page.mouse.up();
  await startDrag(page, await besideName(page, 'Notes'), await nameOf(page, 'Physics'));
  await expect(dragLabel(page, '2 items')).toContainText('to Physics');
  await page.mouse.up();
  // The folder stays closed, and the keyboard goes on with what is next to the moved rows.
  await expectRows(page, 'Algebra', 'Physics', 'Essay');
  await expect(row(page, 'Essay')).toBeFocused();
  // The move can be undone once it is saved.
  await expect(page.getByText('Moved 2 items to “Physics”')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expectRows(page, ...CLOSED);
  await expect(page.getByText('Moved 2 items back')).toBeVisible();
});

test('a document that moves stays open and keeps what was just written', async ({ page }) => {
  await openLibrary(page, LIBRARY);
  await row(page, 'Todo').click();
  await expect(tab(page, 'Todo')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('application', { name: 'Canvas' })).toBeVisible();
  const ink = { x: 600, y: 500 };
  await drawWithPen(page, line({ x: 500, y: 500 }, { x: 700, y: 500 }));
  await startDrag(page, await nameOf(page, 'Todo'), await nameOf(page, 'Physics'));
  await page.mouse.up();
  await expectRows(page, 'Algebra', 'Physics', 'Essay', 'Notes');
  await expectInk(page, ink);
  await expectSavedElements(page, 1);

  await page.reload();
  await expect(tab(page, 'Todo')).toHaveAttribute('aria-selected', 'true');
  await expectInk(page, ink);
  await openFolders(page, 'Physics');
  await expect(row(page, 'Todo')).toHaveAttribute('aria-level', '2');
});

test('a folder does not go into itself, and nothing goes where it already is', async ({ page }) => {
  await openLibrary(page, LIBRARY);
  await openFolders(page, 'Algebra', 'Proofs', 'Physics');
  const rows = [
    'Algebra',
    '  Proofs',
    '    Induction',
    '  Groups',
    '  Matrices',
    'Physics',
    'Essay',
    'Notes',
    'Todo',
  ];

  await startDrag(page, await nameOf(page, 'Algebra'), await nameOf(page, 'Proofs'));
  await expect(dragLabel(page, 'Algebra')).toContainText('not into itself');
  await expect(page.locator('[data-drop-zone]')).toHaveCount(0);
  const essay = await nameOf(page, 'Essay');
  await page.mouse.move(essay.x, essay.y);
  await expect(dragLabel(page, 'Algebra')).toContainText('already here');
  await page.mouse.up();
  await expectRows(page, ...rows);

  // Escape ends a drag that could be dropped.
  await startDrag(page, await nameOf(page, 'Todo'), await nameOf(page, 'Physics'));
  await expect(dropZone(page, 'Physics')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dragLabel(page, 'Todo')).toHaveCount(0);
  await page.mouse.up();
  await expectRows(page, ...rows);

  // A folder and something inside it are one thing.
  await row(page, 'Essay').click();
  await row(page, 'Proofs').click({ modifiers: ['Control'] });
  await row(page, 'Induction').click({ modifiers: ['Control'] });
  await startDrag(page, await nameOf(page, 'Induction'), await nameOf(page, 'Physics'));
  await expect(dragLabel(page, '2 items')).toBeVisible();
  await page.mouse.up();
  await expectRows(
    page,
    'Algebra',
    '  Groups',
    '  Matrices',
    'Physics',
    '  Proofs',
    '    Induction',
    '  Essay',
    'Notes',
    'Todo',
  );
});

test('a closed folder opens after a moment, and the list scrolls at its edges', async ({
  page,
}) => {
  const drafts = Array.from({ length: 40 }, (_, index) => `Sheet ${index + 1}`);
  await openLibrary(page, ['Algebra/', ['Proofs/', ['Induction']], ...drafts]);
  const lower = await emptySpaceAtBottom(page);
  await startDrag(page, await besideName(page, 'Algebra'), lower);
  await expect(row(page, 'Sheet 40')).toHaveAttribute('aria-selected', 'true');
  await expect(row(page, 'Sheet 40')).toBeInViewport();
  await page.mouse.up();
  await page.keyboard.press('Escape');

  // Back up to the folder, which is out of view by now.
  await startDrag(page, await nameOf(page, 'Sheet 38'), { x: lower.x, y: await listTop(page) });
  await expect(row(page, 'Algebra')).toBeInViewport({ ratio: 1 });
  const algebra = await nameOf(page, 'Algebra');
  await page.mouse.move(algebra.x, algebra.y);
  await expect(row(page, 'Proofs')).toBeVisible();
  const proofs = await nameOf(page, 'Proofs');
  await page.mouse.move(proofs.x, proofs.y);
  await expect(row(page, 'Induction')).toBeVisible();
  await page.mouse.up();
  await expect(page.getByText('Moved “Sheet 38” to “Proofs”')).toBeVisible();
  await expect(row(page, 'Sheet 38')).toHaveAttribute('aria-level', '3');
});

async function emptySpaceAtBottom(page: Page) {
  const box = await page.getByRole('complementary', { name: 'Sidebar' }).boundingBox();
  const top = await listTop(page);
  const account = await page.getByRole('button', { name: 'Settings' }).boundingBox();
  if (!box || !account) throw new Error('The sidebar is not on the page.');
  expect(account.y).toBeGreaterThan(top);
  return { x: box.x + box.width * 0.8, y: account.y - 6 };
}

function listTop(page: Page): Promise<number> {
  return explorer(page).evaluate(
    (tree) => (tree.parentElement?.getBoundingClientRect().top ?? 0) + 2,
  );
}

test('the keyboard selects, moves and deletes several items', async ({ page }) => {
  await openLibrary(page, LIBRARY);
  await openFolders(page, 'Physics');
  await row(page, 'Essay').click();
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await expectSelected(page, 'Essay', 'Notes', 'Todo');
  await page.keyboard.press('Shift+ArrowUp');
  await expectSelected(page, 'Essay', 'Notes');

  await row(page, 'Notes').click({ button: 'right' });
  await expect(page.getByRole('menuitem')).toHaveText([
    /^Share as file/,
    /^Move 2 items to…/,
    /^Select/,
    /^Delete 2/,
  ]);
  await page.getByRole('menuitem', { name: 'Move 2 items to…' }).click();
  await page.getByRole('option', { name: 'Physics' }).click();
  await expectRows(page, 'Algebra', 'Physics', '  Essay', '  Notes', 'Todo');

  await row(page, 'Todo').focus();
  await page.keyboard.press('Control+a');
  await expectSelected(page, 'Algebra', 'Physics', 'Essay', 'Notes', 'Todo');
  await page.keyboard.press('Delete');
  const dialog = page.getByRole('dialog', { name: 'Delete 3 items?' });
  await expect(dialog).toContainText('This also deletes the 5 documents inside.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await row(page, 'Todo').focus();
  await page.keyboard.press('Escape');
  await expectSelected(page);

  await row(page, 'Essay').click();
  await row(page, 'Todo').click({ modifiers: ['Shift'] });
  await expectSelected(page, 'Essay', 'Notes', 'Todo');
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: 'Delete 3 items' }).click();
  await expectRows(page, 'Algebra', 'Physics');
  await expect(tab(page, 'Essay')).toHaveCount(0);
});

test('the keyboard stays in the list after renaming and deleting', async ({ page }) => {
  await openLibrary(page, LIBRARY);
  await row(page, 'Essay').click();
  await page.keyboard.press('F2');
  await page.getByRole('textbox', { name: 'Name' }).fill('Letter');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Letter')).toBeFocused();

  await page.keyboard.press('Delete');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(row(page, 'Letter')).toBeFocused();
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: 'Delete draft' }).click();
  await expect(row(page, 'Notes')).toBeFocused();
});

test('what cannot be moved is named, and the rest can still be put back', async ({ page }) => {
  await openLibrary(page, LIBRARY);
  await openFolders(page, 'Physics');
  await forgetDocument(page, 'Todo');
  await startDrag(page, await emptySpace(page), await besideName(page, 'Notes'));
  await page.mouse.up();
  await startDrag(page, await nameOf(page, 'Notes'), await nameOf(page, 'Physics'));
  await page.mouse.up();
  await expect(page.getByText('Could not move 1 of 2 items')).toBeVisible();
  await expect(page.getByText('Not moved: “Todo”.')).toBeVisible();
  await expectRows(page, 'Algebra', 'Physics', '  Notes', 'Essay');
  await undo(page).click();
  await expectRows(page, 'Algebra', 'Physics', 'Essay', 'Notes');
});

test('PDFs from the desktop land in the folder they are dropped on', async ({ page }) => {
  await openLibrary(page, LIBRARY);
  const pdf = createPdf([['Problem 1']]).toString('base64');
  const files = await page.evaluateHandle((data) => {
    const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], 'Sheet.pdf', { type: 'application/pdf' }));
    return transfer;
  }, pdf);
  const physics = await besideName(page, 'Physics');
  const event = { dataTransfer: files, clientX: physics.x, clientY: physics.y };
  await row(page, 'Physics').dispatchEvent('dragover', event);
  await expect(dropZone(page, 'Physics')).toBeVisible();
  await row(page, 'Physics').dispatchEvent('drop', event);
  await expect(tab(page, 'Sheet')).toHaveAttribute('aria-selected', 'true');
  await expect(row(page, 'Sheet')).toHaveAttribute('aria-level', '2');
  await expect(page.locator('[data-drop-zone]')).toHaveCount(0);
});

test('a pen draws the rectangle and drags, like a mouse', async ({ page }) => {
  await openLibrary(page, LIBRARY);
  await openFolders(page, 'Physics');
  await drawWithPen(page, line(await emptySpace(page), await besideName(page, 'Notes')));
  await expectSelected(page, 'Notes', 'Todo');
  await drawWithPen(page, line(await nameOf(page, 'Todo'), await nameOf(page, 'Physics')));
  await expectRows(page, 'Algebra', 'Physics', '  Notes', '  Todo', 'Essay');
});

test.describe('with a finger on a tablet', () => {
  test.use({ viewport: { width: 820, height: 1180 }, isMobile: true });

  test('a finger that rests and moves on drags, also out of the menu', async ({ page }) => {
    await openLibrary(page, LIBRARY);
    await showSidebar(page);
    await openFolders(page, 'Physics');
    const finger = await putFingerDown(page, await nameOf(page, 'Todo'));
    await page.waitForTimeout(SHORT_HOLD_MS);
    await finger.moveTo(await nameOf(page, 'Physics'));
    await expect(dragLabel(page, 'Todo')).toContainText('to Physics');
    await finger.lift();
    await expectRows(page, 'Algebra', 'Physics', '  Todo', 'Essay', 'Notes');
    // The drag was not a tap, so the document did not open.
    await expect(tab(page, 'Todo')).toHaveCount(0);

    const physics = await nameOf(page, 'Physics');
    const other = await putFingerDown(page, await nameOf(page, 'Notes'));
    await page.waitForTimeout(LONG_PRESS_MS);
    await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeVisible();
    await other.moveTo(physics);
    await expect(page.getByRole('menuitem')).toHaveCount(0);
    await expect(dragLabel(page, 'Notes')).toContainText('to Physics');
    await other.lift();
    await expectRows(page, 'Algebra', 'Physics', '  Notes', '  Todo', 'Essay');
    await expect(page.getByRole('complementary', { name: 'Sidebar' })).toBeVisible();
  });

  test('"Select" in the menu chooses several items by tapping', async ({ page }) => {
    await openLibrary(page, LIBRARY);
    await showSidebar(page);
    await openFolders(page, 'Physics');
    const finger = await putFingerDown(page, await nameOf(page, 'Essay'));
    await page.waitForTimeout(LONG_PRESS_MS);
    await finger.lift();
    await page.getByRole('menuitem', { name: 'Select' }).tap();
    await row(page, 'Todo').tap();
    await expectSelected(page, 'Essay', 'Todo');
    const bar = page.getByRole('toolbar', { name: 'Selected items' });
    await expect(bar).toContainText('2 selected');

    await bar.getByRole('button', { name: 'Move to…' }).tap();
    await page.getByRole('option', { name: 'Physics' }).tap();
    await expectRows(page, 'Algebra', 'Physics', '  Essay', '  Todo', 'Notes');
    await expect(bar).toHaveCount(0);
  });

  test('a swipe scrolls the list', async ({ page, browserName }) => {
    test.skip(
      browserName !== 'chromium',
      'Only Chromium can be sent touches that scroll the page.',
    );
    const drafts = Array.from({ length: 60 }, (_, index) => `Sheet ${index + 1}`);
    await openLibrary(page, drafts);
    await showSidebar(page);
    const from = await nameOf(page, 'Sheet 20');
    await drawWithFinger(page, line(from, { x: from.x, y: from.y - 400 }, 20));
    await expect(row(page, 'Sheet 1')).not.toBeInViewport();
    await expect(row(page, 'Sheet 20')).toBeInViewport();
    await expectSelected(page);
    await expect(tab(page, 'Sheet 20')).toHaveCount(0);
  });
});

async function showSidebar(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Show sidebar' }).tap();
  const sidebar = page.getByRole('complementary', { name: 'Sidebar' });
  await expect(sidebar).toBeVisible();
  // It slides in, and the tests need to know where its rows are.
  await expect.poll(async () => (await sidebar.boundingBox())?.x).toBe(0);
}
