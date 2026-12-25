/** A library to try things on in the explorer, and what the tests see of it. */
import { expect, type Locator, type Page } from '@playwright/test';
import { expectSavedElements, openEmptyDraft } from './app.ts';
import type { Point } from './input.ts';

/** Names of folders end in a slash. What is inside a folder follows it as a list. */
export type Library = Array<string | Library>;

interface Item {
  name: string;
  parentId: string | null;
  isFolder: boolean;
}

/** Opens a notebook with these folders and drafts. Every folder is closed. */
export async function openLibrary(page: Page, library: Library): Promise<void> {
  await openEmptyDraft(page);
  await expectSavedElements(page, 0);
  await page.evaluate(async (items) => {
    const settle = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const database = await settle(indexedDB.open('innki'));
    const names = ['folders', 'documents', 'contents'];
    const transaction = database.transaction(names, 'readwrite');
    const [folders, documents, contents] = names.map((name) => transaction.objectStore(name));
    if (!folders || !documents || !contents) throw new Error('The database has changed.');

    // The notebook and the empty draft that are already there. The draft is the model for all others.
    const [notebook] = await settle(folders.getAll());
    const [draft] = await settle(documents.getAll());
    const [content] = await settle(contents.getAll());
    const dates = { createdAt: draft.createdAt, updatedAt: draft.updatedAt };
    for (const { name, parentId, isFolder } of items) {
      if (isFolder) {
        folders.put({ id: name, name, parentId: parentId ?? notebook.id, ...dates });
      } else {
        documents.put({ ...draft, id: name, title: name, folderId: parentId ?? notebook.id });
        contents.put({ ...content, id: name });
      }
    }
    documents.delete(draft.id);
    contents.delete(draft.id);
    await new Promise((resolve) => (transaction.oncomplete = resolve));
    database.close();
  }, itemsOf(library));
  await page.reload();
  // On narrow screens they are in a closed drawer.
  await expect(page.locator('[role=treeitem]').first()).toBeAttached();
}

/** Deletes a draft behind the back of the app, as another window would. */
export async function forgetDocument(page: Page, name: string): Promise<void> {
  await page.evaluate(
    (id) =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open('innki');
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const transaction = opening.result.transaction('documents', 'readwrite');
          transaction.objectStore('documents').delete(id);
          transaction.oncomplete = () => {
            opening.result.close();
            resolve();
          };
        };
      }),
    name,
  );
}

function itemsOf(library: Library, parentId: string | null = null): Item[] {
  return library.flatMap((entry, index) => {
    if (typeof entry !== 'string') return itemsOf(entry, folderName(library[index - 1]));
    const isFolder = entry.endsWith('/');
    return [{ name: isFolder ? folderName(entry) : entry, parentId, isFolder }];
  });
}

function folderName(entry: string | Library | undefined): string {
  if (typeof entry !== 'string') throw new Error('A list has to follow the folder it is in.');
  return entry.slice(0, -1);
}

export function explorer(page: Page): Locator {
  return page.getByRole('tree', { name: 'Documents' });
}

export function row(page: Page, name: string): Locator {
  return page.getByRole('treeitem', { name, exact: true });
}

/** Opens folders with a click on each. */
export async function openFolders(page: Page, ...names: string[]): Promise<void> {
  for (const name of names) {
    await row(page, name).click();
    await expect(row(page, name)).toHaveAttribute('aria-expanded', 'true');
  }
}

/** The middle of the name, by which an item is dragged. */
export function nameOf(page: Page, name: string): Promise<Point> {
  return pointIn(row(page, name).locator('[data-item-grip]'), 0.5, 0.5);
}

/** The blank part of a row beside its name. */
export function besideName(page: Page, name: string): Promise<Point> {
  return pointIn(row(page, name), 0.8, 0.5);
}

/** The empty space below all rows. */
export function emptySpace(page: Page): Promise<Point> {
  return pointIn(explorer(page), 0.8, 0.9);
}

async function pointIn(locator: Locator, shareX: number, shareY: number): Promise<Point> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('It is not on the page.');
  return { x: box.x + box.width * shareX, y: box.y + box.height * shareY };
}

/** Presses the mouse and moves it, so that a test can look before it lets go. */
export async function startDrag(page: Page, from: Point, to: Point): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
}

export async function expectSelected(page: Page, ...names: string[]): Promise<void> {
  const selected = page.locator('[role=treeitem][aria-selected=true]');
  await expect
    .poll(() => selected.evaluateAll((rows) => rows.map((item) => item.getAttribute('aria-label'))))
    .toEqual(names);
}

/** Expects these rows from top to bottom, indented by two spaces per level. */
export async function expectRows(page: Page, ...rows: string[]): Promise<void> {
  const readRows = () =>
    page.getByRole('treeitem').evaluateAll((items) =>
      items.map((item) => {
        const indent = '  '.repeat(Number(item.getAttribute('aria-level')) - 1);
        return indent + item.getAttribute('aria-label');
      }),
    );
  await expect.poll(readRows).toEqual(rows);
}

/** Chooses from the menu above the documents that brings files in. */
export async function addFiles(
  page: Page,
  action: 'Upload PDF' | 'Import from OneNote' | 'Open file',
): Promise<void> {
  await page.getByRole('button', { name: 'Add files' }).click();
  await page.getByRole('menuitem', { name: action }).click();
}
