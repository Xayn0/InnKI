/** Notebooks dashboard, per-notebook isolation, moving across notebooks, Loose notes, and reload. */
import { expect, type Page } from '@playwright/test';
import { createDraft, createNotebook, openNotebook, tab } from './support/app.ts';
import { row } from './support/explorer.ts';
import { test } from './support/test.ts';

const card = (page: Page, name: string) =>
  page
    .getByRole('listitem')
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .first();

const moreFor = (page: Page, name: string) =>
  page.getByRole('button', { name: `More for “${name}”` });

const quickOpen = (page: Page) => page.getByRole('dialog', { name: 'Go to document' });

test('empty dashboard invites a new notebook and opens the example on demand', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('button', { name: 'New notebook' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'See an example' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Sidebar' })).toBeHidden();

  await page.getByRole('button', { name: 'See an example' }).click();
  await expect(tab(page, 'Subsets of S')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Example' })).toBeVisible();

  await page.getByRole('button', { name: 'All notebooks' }).click();
  await expect(card(page, 'Example')).toBeVisible();
});

test('scopes sidebar, tabs, and Quick open to the open notebook, and searches all on the dashboard', async ({
  page,
}) => {
  await page.goto('./');
  await createNotebook(page, 'Linear algebra');
  await createDraft(page, 'Untitled');
  await row(page, 'Untitled').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Eigenvalues');
  await page.keyboard.press('Enter');
  await expect(tab(page, 'Eigenvalues')).toBeVisible();

  await page.getByRole('button', { name: 'New folder' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Sheets');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Sheets')).toBeVisible();

  // Back to dashboard via button, create a second notebook.
  await page.getByRole('button', { name: 'All notebooks' }).click();
  await expect(card(page, 'Linear algebra')).toBeVisible();
  await createNotebook(page, 'Physics II');
  await createDraft(page, 'Untitled');
  await row(page, 'Untitled').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Waves');
  await page.keyboard.press('Enter');
  await expect(tab(page, 'Waves')).toBeVisible();

  // Sidebar and Quick open inside Physics II only show Physics II's items.
  await expect(row(page, 'Eigenvalues')).toHaveCount(0);
  await expect(row(page, 'Sheets')).toHaveCount(0);
  await page.keyboard.press('Control+p');
  await expect(quickOpen(page).getByRole('option', { name: /Waves/ })).toBeVisible();
  await expect(quickOpen(page).getByRole('option', { name: /Eigenvalues/ })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Reloading inside Physics II restores Physics II and its tab.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Physics II' })).toBeVisible();
  await expect(tab(page, 'Waves')).toHaveAttribute('aria-selected', 'true');

  // Browser back button returns to the dashboard, where Quick open searches every notebook.
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Notebooks' })).toBeVisible();
  await page.keyboard.press('Control+p');
  await expect(quickOpen(page).getByRole('option', { name: /Waves/ })).toBeVisible();
  await expect(quickOpen(page).getByRole('option', { name: /Eigenvalues/ })).toBeVisible();
  await quickOpen(page)
    .getByRole('option', { name: /Eigenvalues/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Linear algebra' })).toBeVisible();
  await expect(tab(page, 'Eigenvalues')).toBeVisible();
});

test('renames notebooks, moves drafts across notebooks, deletes a notebook, and collects Loose notes', async ({
  page,
}) => {
  await page.goto('./');
  await createNotebook(page, 'Math');
  await createDraft(page, 'Untitled');

  // Seed a loose root document (from pre-1.3 layout) directly into IndexedDB.
  await page.evaluate(async () => {
    const settle = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const db = await settle(indexedDB.open('innki'));
    const tx = db.transaction(['documents', 'contents'], 'readwrite');
    const [draft] = await settle(tx.objectStore('documents').getAll());
    const [content] = await settle(tx.objectStore('contents').getAll());
    tx.objectStore('documents').put({ ...draft, id: 'loose-1', title: 'Old note', folderId: null });
    tx.objectStore('contents').put({ ...content, id: 'loose-1' });
    await new Promise((resolve) => (tx.oncomplete = resolve));
    db.close();
  });
  await page.reload();
  await page.getByRole('button', { name: 'All notebooks' }).click();
  await expect(card(page, 'Loose notes')).toBeVisible();

  // Create a second notebook and rename it from the card menu.
  await createNotebook(page, 'Drafts');
  await page.getByRole('button', { name: 'All notebooks' }).click();
  await moreFor(page, 'Drafts').click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'Name of the notebook' }).fill('Physics');
  await page.keyboard.press('Enter');
  await expect(card(page, 'Physics')).toBeVisible();

  // Move Untitled from Math into Physics via "Move to…".
  await openNotebook(page, 'Math');
  await row(page, 'Untitled').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move to…' }).click();
  await page
    .getByRole('dialog', { name: /Move “Untitled”/ })
    .getByRole('option', { name: 'Physics' })
    .click();
  await expect(page.getByText('Moved “Untitled” to “Physics”')).toBeVisible();
  await expect(row(page, 'Untitled')).toHaveCount(0);

  // Collect Loose notes into a new notebook.
  await page.getByRole('button', { name: 'All notebooks' }).click();
  await moreFor(page, 'Loose notes').click();
  await page.getByRole('menuitem', { name: 'Put all into a new notebook' }).click();
  await page.getByRole('textbox', { name: 'Name of the notebook' }).fill('Archive');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Archive' })).toBeVisible();
  await expect(row(page, 'Old note')).toBeVisible();

  // Delete Physics notebook from dashboard.
  await page.getByRole('button', { name: 'All notebooks' }).click();
  await expect(card(page, 'Loose notes')).toHaveCount(0);
  await moreFor(page, 'Physics').click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page
    .getByRole('dialog', { name: /Delete “Physics”/ })
    .getByRole('button', { name: 'Delete notebook' })
    .click();
  await expect(card(page, 'Physics')).toHaveCount(0);
});
