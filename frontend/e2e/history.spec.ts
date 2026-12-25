/**
 * End-to-end tests for Version history and Recently deleted: previews, restore as one undo step,
 * open as a new draft, AI conversation preservation, folders, PDF asset retention, accounts,
 * unmigrated database fallback, and phone layout.
 */
import { expect, type Page } from '@playwright/test';
import { stubAccountApi } from './support/accountApi.ts';
import { run, stubAgent } from './support/agentApi.ts';
import {
  createDraft,
  createNotebook,
  expectInk,
  expectSavedElements,
  NOTEBOOK,
  openEmptyDraft,
  openNotebook,
  tab,
} from './support/app.ts';
import { createPdf } from './support/createPdf.ts';
import { drawWithPen, line } from './support/input.ts';
import { FakeSupabase } from './support/supabase.ts';
import { test } from './support/test.ts';

const FIRST_STROKE = line({ x: 400, y: 340 }, { x: 560, y: 340 });
const ON_FIRST = { x: 480, y: 340 };
const SECOND_STROKE = line({ x: 400, y: 480 }, { x: 560, y: 480 });
const ON_SECOND = { x: 480, y: 480 };

const EMAIL = 'ada@example.com';

const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });
const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Sidebar' });

/** Translates canvas-local points into viewport points so panel toggles never skew ink checks. */
async function canvasPoint(page: Page, x: number, y: number) {
  const box = await page.getByRole('application', { name: 'Canvas' }).first().boundingBox();
  if (!box) throw new Error('Canvas is not visible');
  return { x: box.x + x, y: box.y + y };
}

async function openRecentlyDeleted(page: Page) {
  await sidebar(page)
    .getByRole('button', { name: /Recently deleted/ })
    .click();
  const trash = dialog(page, 'Recently deleted');
  await expect(trash).toBeVisible();
  return trash;
}

async function signIn(page: Page, supabase: FakeSupabase): Promise<void> {
  supabase.addAccount(EMAIL, 'correct horse');
  await stubAccountApi(page);
  await supabase.serve(page);
  await page.goto('./');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill(EMAIL);
  await page.getByLabel('Password', { exact: true }).fill('correct horse');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: EMAIL })).toBeVisible();
  await createNotebook(page, NOTEBOOK);
}

/** Uploads a PDF into a new folder. */
async function addFolderWithPdf(page: Page, folder: string, title: string): Promise<void> {
  await page.getByRole('button', { name: 'New folder' }).click();
  const nameInput = page.getByRole('textbox', { name: 'Name' });
  await nameInput.fill(folder);
  await nameInput.press('Enter');
  await page.getByRole('treeitem', { name: folder }).click({ button: 'right' });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'Upload PDF here' }).click();
  const buffer = createPdf([['Problem 1', 'Compute the integral.']]);
  await (await chooser).setFiles({ name: `${title}.pdf`, mimeType: 'application/pdf', buffer });
  await expect(tab(page, title)).toBeVisible();
}

async function countLocalAssets(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const settle = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const db = await settle(indexedDB.open('innki'));
    const assets = (await settle(
      db.transaction('assets').objectStore('assets').getAll(),
    )) as unknown[];
    db.close();
    return assets.length;
  });
}

/** A version is written after the save that it follows, and a reload in between would cut it off. */
async function expectStoredVersions(page: Page, count: number): Promise<void> {
  const readCount = () =>
    page.evaluate(async () => {
      // Opening a database that is not there yet would create it without its stores.
      const databases = await indexedDB.databases();
      if (!databases.some(({ name }) => name === 'innki-history')) return 0;
      const settle = <T>(request: IDBRequest<T>) =>
        new Promise<T>((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const database = await settle(indexedDB.open('innki-history'));
      const stored = await settle(database.transaction('versions').objectStore('versions').count());
      database.close();
      return stored;
    });
  await expect.poll(readCount, { message: 'stored versions' }).toBe(count);
}

async function openHistoryFromPalette(page: Page): Promise<void> {
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Search commands').fill('Version history');
  await page.getByRole('option', { name: 'Version history' }).click();
  await expect(dialog(page, 'Version history')).toBeVisible();
}

test('version history shows a real preview, opens as a new draft, and restores as one undo step', async ({
  page,
}) => {
  await openEmptyDraft(page);
  await drawWithPen(page, FIRST_STROKE);
  await expectSavedElements(page, 1);
  await expectStoredVersions(page, 1);

  // Reload so the 1-stroke canvas becomes the opening state of the next session.
  await page.reload();
  await expectInk(page, ON_FIRST);
  await drawWithPen(page, SECOND_STROKE);
  await expectSavedElements(page, 2);

  // Open Version history from the tab context menu.
  await tab(page, 'Untitled').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Version history' }).click();
  const history = dialog(page, 'Version history');
  await expect(history).toBeVisible();

  const options = history.getByRole('option');
  await expect(options).toHaveCount(2);
  // First (newest) stored version is the 1-stroke state captured on opening before the second edit.
  const preview = history.locator('img[alt^="Preview of version"]');
  await expect(preview).toBeVisible();
  await expect
    .poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);

  // Open that earlier 1-stroke version as a new draft without changing Untitled.
  await history.getByRole('button', { name: 'Open as a new draft' }).click();
  await expect(tab(page, 'Untitled (copy)')).toHaveAttribute('aria-selected', 'true');
  await expectInk(page, ON_FIRST);
  await expectInk(page, ON_SECOND, false);

  // Switch back to Untitled, open Version history via the command palette, and restore the 1-stroke state.
  await tab(page, 'Untitled').click();
  await expectInk(page, ON_SECOND);
  await openHistoryFromPalette(page);
  await expect(history.getByRole('option').first()).toBeVisible();
  await history.getByRole('button', { name: 'Restore this version' }).click();
  await expect(history).toBeHidden();

  await expectInk(page, ON_FIRST);
  await expectInk(page, ON_SECOND, false);

  // A restore is one undo step: Ctrl+Z brings the second stroke right back.
  await page.getByRole('application', { name: 'Canvas' }).focus();
  await page.keyboard.press('Control+z');
  await expectInk(page, ON_SECOND);

  // The state right before the restore was also saved to history.
  await openHistoryFromPalette(page);
  await expect(history.getByText('Before restore')).toBeVisible();
});

test('restoring a version keeps the AI conversation, and restoring a deleted document brings it back completely', async ({
  page,
}) => {
  await stubAgent(page, () => run('There are 16 subsets.'));
  await openEmptyDraft(page);
  await drawWithPen(
    page,
    line(await canvasPoint(page, 160, 340), await canvasPoint(page, 320, 340)),
  );
  await expectSavedElements(page, 1);

  await page.getByRole('button', { name: 'Show assistant' }).click();
  await page.getByRole('textbox', { name: 'Ask the assistant' }).fill('How many subsets?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('log').getByText('There are 16 subsets.')).toBeVisible();

  await page.reload();
  await expectInk(page, await canvasPoint(page, 240, 340));
  await drawWithPen(
    page,
    line(await canvasPoint(page, 160, 480), await canvasPoint(page, 320, 480)),
  );
  await expectSavedElements(page, 2);

  // Below 1280px, opening the assistant hides the sidebar, so show it to use the explorer menu.
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  await page.getByRole('treeitem', { name: 'Untitled', exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Version history' }).click();
  const history = dialog(page, 'Version history');
  await history.getByRole('button', { name: 'Restore this version' }).click();
  await expect(history).toBeHidden();

  await expectInk(page, await canvasPoint(page, 240, 340));
  await expectInk(page, await canvasPoint(page, 240, 480), false);
  // The conversation belongs to the document and stays intact.
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await expect(page.getByRole('log').getByText('There are 16 subsets.')).toBeVisible();

  // Delete the document and check the 30-day message.
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  // The view is kept as well, so the sidebar has to have made its room, and be at rest.
  await expect
    .poll(async () => {
      const before = await canvasPoint(page, 0, 0);
      await page.waitForTimeout(200);
      return before.x > 0 && (await canvasPoint(page, 0, 0)).x === before.x;
    })
    .toBe(true);
  await expectInk(page, await canvasPoint(page, 240, 340));
  await page.getByRole('treeitem', { name: 'Untitled', exact: true }).focus();
  await page.keyboard.press('Delete');
  await dialog(page, 'Delete “Untitled”?').getByRole('button', { name: 'Delete draft' }).click();
  await expect(page.getByText('restore it from Recently deleted for 30 days')).toBeVisible();

  // Restore it from Recently deleted: both the canvas and the AI conversation come back.
  const trash = await openRecentlyDeleted(page);
  await trash.getByRole('button', { name: 'Restore' }).click();
  await page.keyboard.press('Escape');

  await expect(tab(page, 'Untitled')).toBeVisible();
  await expectInk(page, await canvasPoint(page, 240, 340));
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await expect(page.getByRole('log').getByText('There are 16 subsets.')).toBeVisible();
});

test('Recently deleted restores folders, falls back to top level when parent is gone, and manages PDF assets', async ({
  page,
}) => {
  await openEmptyDraft(page);

  // Create folder "Physics" and upload a PDF inside it.
  await addFolderWithPdf(page, 'Physics', 'Sheet');
  const heading = { x: 395, y: 220 };
  await expectInk(page, heading);
  await expect.poll(() => countLocalAssets(page)).toBe(1);

  // Delete the PDF, then delete its folder too so its original folder is gone.
  await page.getByRole('treeitem', { name: 'Sheet', exact: true }).focus();
  await page.keyboard.press('Delete');
  await dialog(page, 'Delete “Sheet”?').getByRole('button', { name: 'Delete PDF' }).click();
  await expect(page.getByRole('treeitem', { name: 'Sheet' })).toHaveCount(0);
  // PDF asset must NOT be removed while Sheet is in Recently deleted.
  expect(await countLocalAssets(page)).toBe(1);

  await page.getByRole('treeitem', { name: 'Physics', exact: true }).focus();
  await page.keyboard.press('Delete');
  await dialog(page, 'Delete “Physics”?').getByRole('button', { name: 'Delete folder' }).click();
  await expect(page.getByRole('treeitem', { name: 'Physics' })).toHaveCount(0);

  // Restore Sheet: since Physics is gone, Sheet returns to the top level with its PDF intact.
  const trash = await openRecentlyDeleted(page);
  const sheetRow = trash.locator('li', { hasText: 'Sheet' });
  await expect(sheetRow).toContainText('Restores to top level');
  await sheetRow.getByRole('button', { name: 'Restore' }).click();
  await expect(trash.locator('li', { hasText: 'Sheet' })).toHaveCount(0);

  // Restore Physics too.
  await trash
    .locator('li', { hasText: 'Physics' })
    .getByRole('button', { name: 'Restore' })
    .click();
  await expect(trash.getByText('Nothing in Recently deleted')).toBeVisible();
  await page.keyboard.press('Escape');

  await expect(page.getByRole('treeitem', { name: 'Sheet' })).toHaveAttribute('aria-level', '1');
  await expectInk(page, heading);
  await page.getByRole('button', { name: 'All notebooks' }).click();
  await openNotebook(page);
  await expect(page.getByRole('treeitem', { name: 'Physics' })).toBeVisible();

  // Delete Sheet again and remove it permanently: now its PDF asset MUST be removed.
  await page.getByRole('button', { name: 'All notebooks' }).click();
  await openNotebook(page, 'Loose notes');
  await page.getByRole('treeitem', { name: 'Sheet', exact: true }).focus();
  await page.keyboard.press('Delete');
  await dialog(page, 'Delete “Sheet”?').getByRole('button', { name: 'Delete PDF' }).click();
  const trashAgain = await openRecentlyDeleted(page);
  await trashAgain.getByRole('button', { name: 'Delete Sheet permanently' }).click();
  await trashAgain.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(trashAgain.getByText('Nothing in Recently deleted')).toBeVisible();
  await expect.poll(() => countLocalAssets(page)).toBe(0);
});

test('signed-in accounts sync history and trash, isolate sign-out, and degrade cleanly if unmigrated', async ({
  page,
}) => {
  const supabase = new FakeSupabase();
  await signIn(page, supabase);

  await createDraft(page, 'Untitled');
  await drawWithPen(page, FIRST_STROKE);
  await expect.poll(() => supabase.documentVersions.length).toBe(1);

  // Simulate an unmigrated database: saving and deleting keep working, history says unavailable.
  supabase.isHistoryMissing = true;
  await drawWithPen(page, SECOND_STROKE);
  await expect
    .poll(
      () =>
        (supabase.documents[0]?.content as { scene?: { order?: string[] } } | undefined)?.scene
          ?.order?.length,
    )
    .toBe(2);

  await openHistoryFromPalette(page);
  await expect(dialog(page, 'Version history')).toContainText('Version history is not available');
  await page.keyboard.press('Escape');

  // Re-enable history tables, delete the document into account trash, then sign out.
  supabase.isHistoryMissing = false;
  await page.getByRole('treeitem', { name: 'Untitled', exact: true }).focus();
  await page.keyboard.press('Delete');
  await dialog(page, 'Delete “Untitled”?').getByRole('button', { name: 'Delete draft' }).click();
  await expect.poll(() => supabase.deletedDocuments.length).toBe(1);

  await page.getByRole('button', { name: EMAIL }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();

  // Guest Recently deleted must not show anything from the signed-out account.
  await expect(page.getByRole('button', { name: /Recently deleted/ })).toHaveCount(0);
  await createNotebook(page, 'Guest');
  const trash = await openRecentlyDeleted(page);
  await expect(trash).toContainText('Nothing in Recently deleted');
});

test('an account gets a folder back complete, and is asked before something is deleted for good', async ({
  page,
}) => {
  const supabase = new FakeSupabase();
  await signIn(page, supabase);
  await addFolderWithPdf(page, 'Physics', 'Sheet');
  await expect.poll(() => supabase.documents.length).toBe(1);
  const folder = page.getByRole('treeitem', { name: 'Physics', exact: true });
  const deleteFolder = async () => {
    await folder.focus();
    await page.keyboard.press('Delete');
    await dialog(page, 'Delete “Physics”?').getByRole('button', { name: 'Delete folder' }).click();
  };

  await deleteFolder();
  await expect(folder).toHaveCount(0);
  expect(supabase.files.size).toBe(1);
  const trash = await openRecentlyDeleted(page);
  await expect(trash.getByText('1 document ·')).toBeVisible();
  await trash.getByRole('button', { name: 'Restore' }).click();
  await expect(trash).toContainText('Nothing in Recently deleted');
  await page.keyboard.press('Escape');
  await expect(folder).toBeVisible();
  await expect(page.getByRole('treeitem', { name: 'Sheet' })).toHaveAttribute('aria-level', '2');

  supabase.isTrashFull = true;
  await deleteFolder();
  const question = dialog(page, 'Delete “Physics” permanently?');
  await expect(question).toContainText('Recently deleted has no room for this.');
  await expect(question).toContainText('This also deletes the document inside.');
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(folder).toBeVisible();
  expect(supabase.documents).toHaveLength(1);

  await deleteFolder();
  await question.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(folder).toHaveCount(0);
  await expect.poll(() => supabase.files.size).toBe(0);
  expect([...supabase.documents, ...supabase.deletedDocuments]).toEqual([]);
});

test('two windows keep concurrent saves and history consistent without losing work', async ({
  page,
  context,
}) => {
  await openEmptyDraft(page);
  await drawWithPen(page, FIRST_STROKE);
  await expectSavedElements(page, 1);

  // Open a second window on the same document; both windows edit independently.
  const second = await context.newPage();
  await second.goto('./');
  await openNotebook(second);
  await expectInk(second, ON_FIRST);

  await drawWithPen(page, SECOND_STROKE);
  await expectSavedElements(page, 2);

  const thirdStroke = line({ x: 400, y: 600 }, { x: 560, y: 600 });
  await drawWithPen(second, thirdStroke);
  // ContentSync merges both windows' strokes so all 3 are preserved on disk.
  await expectSavedElements(second, 3);

  // Window 2 deletes Untitled into Recently deleted; Window 1 can still restore it cleanly.
  await second.getByRole('treeitem', { name: 'Untitled', exact: true }).focus();
  await second.keyboard.press('Delete');
  await dialog(second, 'Delete “Untitled”?').getByRole('button', { name: 'Delete draft' }).click();
  await expect(second.getByRole('treeitem', { name: 'Untitled' })).toHaveCount(0);
  await second.close();

  await page.reload();
  const trash = await openRecentlyDeleted(page);
  await trash.getByRole('button', { name: 'Restore' }).click();
  await page.keyboard.press('Escape');
  await expect(tab(page, 'Untitled')).toBeVisible();
  await expectSavedElements(page, 3);
});

test('works cleanly at phone size with keyboard navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openEmptyDraft(page);
  await drawWithPen(page, line({ x: 100, y: 300 }, { x: 260, y: 300 }));
  await expectSavedElements(page, 1);
  await expectStoredVersions(page, 1);

  await page.reload();
  await expect(page.getByRole('application', { name: 'Canvas' })).toBeVisible();
  await expectInk(page, { x: 180, y: 300 });
  await drawWithPen(page, line({ x: 100, y: 420 }, { x: 260, y: 420 }));
  await expectSavedElements(page, 2);

  await openHistoryFromPalette(page);
  const history = dialog(page, 'Version history');
  const firstOption = history.getByRole('option').first();
  await firstOption.focus();
  await page.keyboard.press('ArrowDown');
  await expect(history.getByRole('option').nth(1)).toHaveAttribute('aria-selected', 'true');
  const box = await history.boundingBox();
  expect(box && box.width <= 390).toBe(true);
});
