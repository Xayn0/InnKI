/**
 * End-to-end test of the owner's hand-drawn rectangle conversation: writing a poem inside an uneven
 * two-stroke slanted rectangle fills it right away, resizing keeps one change in place, and an
 * erase + write in the same run coalesces into one change.
 */
import { expect, type Page } from '@playwright/test';
import { run, stubAgent, type RunRequest } from './support/agentApi.ts';
import { block, expectSavedElements, openEmptyDraft } from './support/app.ts';
import { drawWithPen, line, type Point } from './support/input.ts';
import { test } from './support/test.ts';

const POEM = [
  'The page is wide, the lines are few,  ',
  'a box of quiet, drawn in ink.  ',
  'Here words can rest and take their time,  ',
  'and wander slowly, line by line.',
].join('\n');

interface SavedStroke {
  author: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

async function savedStrokes(page: Page, author: 'user' | 'ai'): Promise<SavedStroke[]> {
  const strokes = await page.evaluate(async () => {
    const settle = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const database = await settle(indexedDB.open('innki'));
    const contents = (await settle(
      database.transaction('contents').objectStore('contents').getAll(),
    )) as Array<{ content: { scene: { elements: Record<string, SavedStroke>; order: string[] } } }>;
    database.close();
    return contents.flatMap(({ content: { scene } }) =>
      scene.order.flatMap((id) => scene.elements[id] ?? []),
    );
  });
  return strokes.filter((stroke) => stroke.author === author);
}

function boxOf(strokes: readonly SavedStroke[]) {
  const left = Math.min(...strokes.map(({ x }) => x));
  const top = Math.min(...strokes.map(({ y }) => y));
  const right = Math.max(...strokes.map(({ x, width }) => x + width));
  const bottom = Math.max(...strokes.map(({ y, height }) => y + height));
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

/** Draws an uneven slanted rectangle in two strokes (main loop + top-left closing stroke). */
async function drawOwnersRectangle(page: Page): Promise<void> {
  const main: Point[] = [
    ...line({ x: 385, y: 205 }, { x: 1015, y: 175 }, 14),
    ...line({ x: 1015, y: 175 }, { x: 1065, y: 475 }, 14).slice(1),
    ...line({ x: 1065, y: 475 }, { x: 345, y: 448 }, 14).slice(1),
    ...line({ x: 345, y: 448 }, { x: 300, y: 214 }, 14).slice(1),
  ];
  const closer = line({ x: 300, y: 214 }, { x: 376, y: 202 }, 6);
  await drawWithPen(page, main);
  await drawWithPen(page, closer);
  await expectSavedElements(page, 2);
}

async function sendMessage(page: Page, text: string): Promise<void> {
  const input = page.getByRole('textbox', { name: 'Ask the assistant' });
  await input.fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
}

test('writes a poem filling an uneven rectangle, resizes in place, and coalesces erase + write', async ({
  page,
}) => {
  await openEmptyDraft(page);
  await drawOwnersRectangle(page);

  let turn = 0;
  const requests = await stubAgent(
    page,
    ({ canvas }: RunRequest) => {
      turn += 1;
      const frame = canvas.regions.find((region) => !region.pending);
      const pending = canvas.regions.find((region) => region.pending);
      if (turn === 1) {
        return run('', {
          id: 'p1',
          kind: 'write',
          style: 'handwriting',
          markdown: POEM,
          anchor: { regionId: frame?.id },
          placement: 'inside',
          width: 'medium',
        });
      }
      if (turn === 2) {
        return run('', {
          id: 'p2',
          kind: 'move',
          regionIds: [pending?.id ?? ''],
          anchor: {},
          placement: 'auto',
          size: 'smaller',
        });
      }
      if (turn === 3) {
        return run('', {
          id: 'p3',
          kind: 'move',
          regionIds: [pending?.id ?? ''],
          anchor: { regionId: frame?.id },
          placement: 'inside',
          size: 'fill',
        });
      }
      // Even if a model erases a pending result and writes it anew, in either order, it is one change.
      const erase = { id: `e${turn}`, kind: 'erase', regionIds: [pending?.id ?? ''] };
      const write = {
        id: `p${turn}`,
        kind: 'write',
        style: 'handwriting',
        markdown: POEM,
        anchor: { regionId: frame?.id },
        placement: 'inside',
        width: 'medium',
        size: 'fill',
      };
      return turn === 4 ? run('', erase, write) : run('', write, erase);
    },
    4,
  );

  await page.getByRole('button', { name: 'Show assistant' }).click();
  const canvasAccept = page
    .getByRole('region', { name: 'Editor' })
    .getByRole('button', { name: 'Accept', exact: true });
  const canvasErase = page
    .getByRole('region', { name: 'Editor' })
    .getByRole('button', { name: 'Erase', exact: true });
  const changeStatus = page.getByRole('complementary', { name: 'Assistant' }).getByRole('status');

  // Turn 1: fills the drawn rectangle right away with one pending change.
  await sendMessage(page, 'write a poem in the rectangle');
  await expect(page.getByText('1 change on the canvas.')).toHaveCount(1);
  await expect(canvasAccept).toHaveCount(1);
  await expect(canvasErase).toHaveCount(0);
  await expect(changeStatus).toHaveText('1 change');

  // Turn 2: make it smaller -> still one pending change, and the next request sees it smaller.
  await sendMessage(page, 'make it smaller');
  await expect(page.getByText('1 change on the canvas.')).toHaveCount(2);
  await expect(canvasAccept).toHaveCount(1);
  await expect(changeStatus).toHaveText('1 change');
  const firstPoemRect = requests[1]?.canvas.regions.find((r) => r.pending)?.rect;

  // Turn 3: fill the whole rect -> still one pending change, grown back to fill.
  await sendMessage(page, 'make it fit the whole rect');
  await expect(page.getByText('1 change on the canvas.')).toHaveCount(3);
  await expect(canvasAccept).toHaveCount(1);
  await expect(changeStatus).toHaveText('1 change');
  const smallerPoemRect = requests[2]?.canvas.regions.find((r) => r.pending)?.rect;
  expect(firstPoemRect && smallerPoemRect).toBeTruthy();
  expect(smallerPoemRect!.height).toBeLessThan(firstPoemRect!.height * 0.8);

  // Turn 4: erase + write in the same run -> coalesced to ONE pending change, no Erase pill.
  await sendMessage(page, 'i meant that old poem, make it larger and wider, fill the rectangle');
  await expect(page.getByText('1 change on the canvas.')).toHaveCount(4);
  await expect(canvasAccept).toHaveCount(1);
  await expect(canvasErase).toHaveCount(0);
  await expect(changeStatus).toHaveText('1 change');
  const filledPoemRect = requests[3]?.canvas.regions.find((r) => r.pending)?.rect;
  expect(filledPoemRect!.height).toBeGreaterThan(smallerPoemRect!.height * 1.3);

  // Turn 5: the same in the other order. The new poem takes the place of the old one.
  await sendMessage(page, 'and another one');
  await expect(page.getByText('1 change on the canvas.')).toHaveCount(5);
  await expect(canvasAccept).toHaveCount(1);
  await expect(canvasErase).toHaveCount(0);
  await expect(changeStatus).toHaveText('1 change');

  // Accept the single change and verify the saved handwriting fills the interior without crossing.
  await canvasAccept.click();
  await expect
    .poll(() => savedStrokes(page, 'ai').then(({ length }) => length))
    .toBeGreaterThan(20);
  const frameBox = boxOf(await savedStrokes(page, 'user'));
  const poemBox = boxOf(await savedStrokes(page, 'ai'));
  expect(poemBox.left).toBeGreaterThan(frameBox.left);
  expect(poemBox.top).toBeGreaterThan(frameBox.top);
  expect(poemBox.right).toBeLessThan(frameBox.right);
  expect(poemBox.bottom).toBeLessThan(frameBox.bottom);
  expect(
    Math.max(poemBox.width / frameBox.width, poemBox.height / frameBox.height),
  ).toBeGreaterThan(0.55);
});

test('fills a drawn rectangle with a typed block scaled cleanly inside the borders', async ({
  page,
}) => {
  await openEmptyDraft(page);
  await drawOwnersRectangle(page);

  await stubAgent(
    page,
    ({ canvas }: RunRequest) => {
      const frame = canvas.regions[0];
      return run('', {
        id: 'typed-1',
        kind: 'write',
        style: 'typed',
        markdown: 'The page is wide, the lines are few,\na box of quiet, drawn in ink.',
        anchor: { regionId: frame?.id },
        placement: 'inside',
        width: 'medium',
      });
    },
    4,
  );

  await page.getByRole('button', { name: 'Show assistant' }).click();
  await sendMessage(page, 'write a typed poem in the rectangle');
  const canvasAccept = page
    .getByRole('region', { name: 'Editor' })
    .getByRole('button', { name: 'Accept', exact: true });
  await expect(canvasAccept).toHaveCount(1);
  const poem = block(page, 'The page is wide');
  // Markdown would join the two lines.
  await expect(poem.locator('br')).toHaveCount(1);
  const placed = await poem.boundingBox();
  expect(placed).not.toBeNull();
  // Frame is ~765 x 300 on screen; the scaled block should substantially fill its interior.
  expect(placed!.width).toBeGreaterThan(360);
  expect(placed!.height).toBeGreaterThan(100);
});
