/** The paper of a draft: its fixed corner at the top left, and that it grows to the right and downwards. */
import { devices, expect, type Locator, type Page } from '@playwright/test';
import {
  block,
  createDraft,
  expectInk,
  expectSavedElements,
  openEmptyDraft,
  tab,
  tool,
} from './support/app.ts';
import { drawWithFinger, drawWithPen, line, pinch, type Point } from './support/input.ts';
import { test } from './support/test.ts';

/** Where the corner of the paper is on the canvas while the view rests there. */
const CORNER = { x: 24, y: 76 };

const canvasOf = (parent: Page | Locator) =>
  parent.getByRole('application', { name: 'Canvas' }).first();

/** Translates positions on the canvas into positions on the page. */
async function pointsOn(canvas: Locator): Promise<(x: number, y: number) => Point> {
  const box = await canvas.boundingBox();
  if (!box) throw new Error('The canvas is not on the page.');
  return (x, y) => ({ x: box.x + x, y: box.y + y });
}

function note(text: string, x: number, y: number) {
  return {
    ...{ id: text, type: 'text', author: 'user', createdAt: 1, x, y, width: 100, height: 28 },
    ...{ text, fontSize: 20, color: 'ink.default' },
  };
}

type StoredNote = ReturnType<typeof note>;
type StoredCamera = Point & { zoom: number };

/** Opens a draft that some earlier visit has left behind like this. */
async function openStored(
  page: Page,
  notes: StoredNote[],
  camera: StoredCamera | null = null,
): Promise<void> {
  await openEmptyDraft(page);
  await expectSavedElements(page, 0);
  // Closing the tab flushes the initial camera so reloading cannot overwrite the seeded scene.
  await page.getByRole('button', { name: 'Close Untitled' }).click();
  await expect(tab(page, 'Untitled')).toBeHidden();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const settle = <T>(request: IDBRequest<T>) =>
          new Promise<T>((resolve, reject) => {
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
        const database = await settle(indexedDB.open('innki'));
        const [stored] = await settle(
          database.transaction('contents').objectStore('contents').getAll(),
        );
        database.close();
        return stored?.content?.camera !== null;
      }),
    )
    .toBe(true);
  await page.evaluate(
    async ([elements, view]) => {
      const settle = <T>(request: IDBRequest<T>) =>
        new Promise<T>((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const database = await settle(indexedDB.open('innki'));
      const tx = database.transaction('contents', 'readwrite');
      const store = tx.objectStore('contents');
      const [stored] = await settle(store.getAll());
      stored.content.camera = view;
      stored.content.scene.elements = Object.fromEntries(elements.map((item) => [item.id, item]));
      stored.content.scene.order = elements.map(({ id }) => id);
      store.put(stored);
      await new Promise((resolve) => (tx.oncomplete = resolve));
      database.close();
    },
    [notes, camera] as const,
  );
  await page.getByRole('treeitem', { name: 'Untitled', exact: true }).click();
  await expect(canvasOf(page)).toBeVisible();
  await canvasOf(page).focus();
}

/** The stored positions of all elements, in the order in which they were made. */
function storedPositions(page: Page): Promise<Point[]> {
  return page.evaluate(async () => {
    const settle = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const database = await settle(indexedDB.open('innki'));
    const [stored] = await settle(
      database.transaction('contents').objectStore('contents').getAll(),
    );
    database.close();
    const { elements, order } = stored.content.scene;
    return order.map((id: string) => ({ x: elements[id].x, y: elements[id].y }));
  });
}

/** Where a note is on the canvas. */
async function placeOf(page: Page, text: string): Promise<Point> {
  const origin = (await pointsOn(canvasOf(page)))(0, 0);
  const box = await block(page, text).boundingBox();
  if (!box) throw new Error(`${text} is not on the page.`);
  return { x: Math.round(box.x - origin.x), y: Math.round(box.y - origin.y) };
}

async function scroll(page: Page, x: number, y: number): Promise<void> {
  const at = (await pointsOn(canvasOf(page)))(400, 400);
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(x, y);
}

test('a new draft is one screen of paper and grows with what is written', async ({ page }) => {
  await openEmptyDraft(page);
  const at = await pointsOn(canvasOf(page));

  // Beside the paper, nothing can be written or typed.
  await drawWithPen(page, line(at(6, 200), at(16, 300)));
  await tool(page, 'Text').click();
  await page.mouse.click(at(10, 400).x, at(10, 400).y);
  await expect(page.getByRole('textbox', { name: 'Text', exact: true })).toHaveCount(0);

  await tool(page, 'Pen').click();
  await scroll(page, 3000, 3000);
  await drawWithPen(page, line(at(CORNER.x + 100, 600), at(CORNER.x + 300, 600)));
  await expectSavedElements(page, 1);
  // It is where it would be without the scrolling, but for half the thickness of the line.
  expect((await storedPositions(page))[0]?.y).toBeCloseTo(600 - CORNER.y - 1, -1);

  await scroll(page, 0, 3000);
  await drawWithPen(page, line(at(CORNER.x + 100, 600), at(CORNER.x + 300, 600)));
  await expectSavedElements(page, 2);
  expect((await storedPositions(page))[1]?.y).toBeGreaterThan(900);
});

test('ink ends at the edge, and what comes back is the same stroke', async ({ page }) => {
  await openEmptyDraft(page);
  const at = await pointsOn(canvasOf(page));
  await drawWithPen(page, [
    ...line(at(CORNER.x + 90, 200), at(CORNER.x - 18, 260)),
    ...line(at(CORNER.x - 18, 260), at(CORNER.x + 90, 320)),
  ]);
  await expectSavedElements(page, 1);
  expect((await storedPositions(page))[0]?.x).toBe(0);
  await expectInk(page, at(CORNER.x + 45, 225));
  await expectInk(page, at(CORNER.x + 45, 295));

  // What was beyond the edge does not appear when the stroke is moved away from it.
  await page.keyboard.press('Control+a');
  for (let step = 0; step < 4; step += 1) await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Escape');
  await expectInk(page, at(CORNER.x + 245, 225));
  await expectInk(page, at(CORNER.x + 190, 260), false);
});

test('a draft from version 1.0 keeps its positions, and its paper starts before them', async ({
  page,
}) => {
  await openStored(page, [note('First', -400, -250), note('Second', 100, 60)]);
  const first = await placeOf(page, 'First');
  expect(first).toEqual({ x: CORNER.x + 32, y: CORNER.y + 32 });

  await scroll(page, -2000, -2000);
  expect(await placeOf(page, 'First')).toEqual(first);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await expect(block(page, 'First')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(block(page, 'First')).toBeVisible();
  expect(await placeOf(page, 'First')).toEqual(first);
  await expectSavedElements(page, 2);
  expect(await storedPositions(page)).toEqual([
    { x: -400, y: -250 },
    { x: 100, y: 60 },
  ]);
});

test('a view from version 1.0 that is beside the paper opens on it', async ({ page }) => {
  await openStored(page, [note('Alone', 80, 80)], { x: -5000, y: -4000, zoom: 1 });
  expect(await placeOf(page, 'Alone')).toEqual({ x: CORNER.x + 80, y: CORNER.y + 80 });
});

test('a view far below the notes opens where they end', async ({ page }) => {
  await openStored(page, [note('Alone', 80, 80)], { x: 40_000, y: 40_000, zoom: 1 });
  await expect(block(page, 'Alone')).toBeInViewport();
});

test('a huge draft opens where it was left, and its end can be reached', async ({ page }) => {
  const notes = Array.from({ length: 200 }, (_, index) =>
    note(`Line ${index}.`, 40 + (index % 10) * 4000, 40 + index * 300),
  );
  await openStored(page, notes, { x: 11_900, y: 30_800, zoom: 1 });
  expect(await placeOf(page, 'Line 103.')).toEqual({ x: 140, y: 140 });
  await scroll(page, 60_000, 60_000);
  await expect(page.getByRole('button', { name: 'Back to your notes' })).toHaveCount(0);
  await expect(block(page, 'Line 199.')).toBeInViewport();
});

test('two views of a draft have the same paper', async ({ page }) => {
  await openEmptyDraft(page);
  await page.getByRole('button', { name: 'Split right' }).click();
  const left = await pointsOn(canvasOf(page.getByRole('region', { name: 'Left editor' })));
  const right = await pointsOn(canvasOf(page.getByRole('region', { name: 'Right editor' })));
  await drawWithPen(page, line(left(80, 500), left(200, 500)));
  await expectInk(page, right(140, 500));

  // The stroke has made room below it in the other view as well.
  await page.mouse.move(right(100, 300).x, right(100, 300).y);
  await page.mouse.wheel(0, 300);
  await expectInk(page, right(140, 200));
  await expectInk(page, left(140, 500));
});

test('the corner stays where it is when the user pinches there', async ({ page }) => {
  await openStored(page, [note('Corner', 0, 0)]);
  const at = await pointsOn(canvasOf(page));
  await pinch(page, at(500, 400), { from: 300, to: 120 });
  await expect(page.getByRole('button', { name: /^Zoom: / })).not.toHaveText('100%');
  expect(await placeOf(page, 'Corner')).toEqual(CORNER);
});

test('the paper of an empty draft uses the room of a closed panel', async ({ page }) => {
  await openEmptyDraft(page);
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  await expect(page.getByRole('complementary', { name: 'Sidebar' })).toBeHidden();
  await drawWithPen(page, line({ x: CORNER.x + 40, y: 400 }, { x: CORNER.x + 140, y: 400 }));
  await expectSavedElements(page, 1);
  const [stroke] = await storedPositions(page);
  expect(stroke?.x).toBeCloseTo(39, -1);
});

test('a selection stops at the edge as a whole', async ({ page }) => {
  await openStored(page, [note('Left', 100, 100), note('Right', 300, 160)]);
  const at = await pointsOn(canvasOf(page));
  await page.keyboard.press('Control+a');
  await drawWithPen(page, line(at(CORNER.x + 150, CORNER.y + 115), at(2, 2)));
  await expect
    .poll(() => storedPositions(page))
    .toEqual([
      { x: 0, y: 0 },
      { x: 200, y: 60 },
    ]);
});

test('an undo at the end of the paper leaves the view alone', async ({ page }) => {
  await openStored(page, [note('Top', 100, 500)]);
  await scroll(page, 0, 5000);
  const at = await pointsOn(canvasOf(page));
  await drawWithPen(page, line(at(200, 600), at(300, 600)));
  await expectSavedElements(page, 2);
  await scroll(page, 0, 200);
  const place = await placeOf(page, 'Top');
  await page.keyboard.press('Control+z');
  await expectSavedElements(page, 1);
  await scroll(page, 0, 100);
  expect(await placeOf(page, 'Top')).toEqual(place);
});

test.describe('on a phone', () => {
  const { userAgent, deviceScaleFactor } = devices['Pixel 7'];
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, userAgent, deviceScaleFactor });

  test('the example and a new draft start at the corner', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'See an example' }).click();
    await expect(tab(page, 'Subsets of S')).toBeVisible();
    await expect(block(page, 'All subsets of S')).toBeInViewport({ ratio: 1 });

    await createDraft(page, 'Untitled');
    const at = await pointsOn(canvasOf(page));
    await drawWithFinger(page, line(at(CORNER.x + 50, 300), at(CORNER.x + 200, 300)));
    await expectInk(page, at(CORNER.x + 100, 300));
  });
});
