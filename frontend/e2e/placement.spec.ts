/** Large writing on a page that the user has divided, seen from far away. */
import { expect, type Page } from '@playwright/test';
import { run, stubAgent, type RunRequest } from './support/agentApi.ts';
import { block, expectSavedElements, openEmptyDraft } from './support/app.ts';
import { drawWithPen, line, type Point } from './support/input.ts';
import { test } from './support/test.ts';

interface Section {
  id: string;
  rect: { x: number; y: number; width: number; height: number };
  regionIds: string[];
  freeBelow?: number;
}

// Drawing a page full of strokes takes most of the usual 30 seconds when other tests run as well.
test.describe.configure({ timeout: 60_000 });

/** Where the line across the page is. */
const DIVIDER_Y = 420;

/** A capital "E", which takes four strokes. */
async function writeLetter(page: Page, { x, y }: Point, height: number): Promise<void> {
  const width = height * 0.6;
  await drawWithPen(page, line({ x, y }, { x, y: y + height }));
  for (const share of [0, 0.5, 1]) {
    const bar = { x, y: y + share * height };
    await drawWithPen(page, line(bar, { x: x + width, y: bar.y }, 4));
  }
}

interface Stroke {
  author: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What this browser has stored, in the order in which it was written. */
async function savedStrokes(page: Page, author: 'user' | 'ai'): Promise<Stroke[]> {
  const strokes = await page.evaluate(async () => {
    const settle = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const database = await settle(indexedDB.open('innki'));
    const contents = (await settle(
      database.transaction('contents').objectStore('contents').getAll(),
    )) as Array<{ content: { scene: { elements: Record<string, Stroke>; order: string[] } } }>;
    database.close();
    return contents.flatMap(({ content: { scene } }) =>
      scene.order.flatMap((id) => scene.elements[id] ?? []),
    );
  });
  return strokes.filter((stroke) => stroke.author === author);
}

function edgesOf(strokes: readonly Stroke[]) {
  return {
    left: Math.min(...strokes.map(({ x }) => x)),
    top: Math.min(...strokes.map(({ y }) => y)),
    bottom: Math.max(...strokes.map(({ y, height }) => y + height)),
  };
}

async function zoomOut(page: Page, times: number): Promise<void> {
  await page.getByRole('button', { name: /^Zoom/ }).focus();
  await page.mouse.move(500, 400);
  await page.keyboard.down('Control');
  for (let step = 0; step < times; step += 1) await page.mouse.wheel(0, 120);
  await page.keyboard.up('Control');
}

async function stubServer(page: Page, answer: Parameters<typeof stubAgent>[1], version?: number) {
  const requests = await stubAgent(page, answer, version);
  return requests as Array<RunRequest & { canvas: { sections?: Section[] } }>;
}

async function writeDividedPage(page: Page): Promise<void> {
  await zoomOut(page, 12);
  for (const top of [200, 240, 480, 520]) {
    for (const column of [0, 1, 2, 3]) {
      await writeLetter(page, { x: 330 + column * 26, y: top }, 22);
    }
  }
  await drawWithPen(page, line({ x: 310, y: DIVIDER_Y }, { x: 900, y: DIVIDER_Y + 5 }, 20));
  await expectSavedElements(page, 65);
}

/** A slanted box in five strokes, with gaps at two corners, as in a bug report. */
async function drawLooseBox(page: Page): Promise<void> {
  const sides: Point[][] = [
    [
      ...line({ x: 520, y: 190 }, { x: 485, y: 200 }, 4),
      ...line({ x: 485, y: 205 }, { x: 545, y: 480 }),
    ],
    line({ x: 500, y: 190 }, { x: 560, y: 190 }),
    line({ x: 630, y: 189 }, { x: 890, y: 182 }),
    line({ x: 895, y: 183 }, { x: 985, y: 470 }),
    line({ x: 590, y: 482 }, { x: 975, y: 466 }),
  ];
  for (const side of sides) await drawWithPen(page, side);
}

async function ask(page: Page, question: string): Promise<void> {
  const show = page.getByRole('button', { name: 'Show assistant' });
  if (await show.isVisible()) await show.click();
  await page.getByRole('textbox', { name: 'Ask the assistant' }).fill(question);
  await page.getByRole('button', { name: 'Send' }).click();
}

const nextStep = (regionId: string | undefined) =>
  run('', {
    id: 'step',
    kind: 'write',
    style: 'handwriting',
    markdown: 'E E E E',
    anchor: { regionId },
    placement: 'below',
    width: 'medium',
  });

test('a result goes into a loosely drawn box, and the next question knows of it', async ({
  page,
}) => {
  await openEmptyDraft(page);
  await zoomOut(page, 12);
  for (const top of [200, 240, 280]) {
    for (const column of [0, 1, 2, 3]) {
      await writeLetter(page, { x: 330 + column * 26, y: top }, 22);
    }
  }
  await drawLooseBox(page);
  await expectSavedElements(page, 53);
  const box = edgesOf((await savedStrokes(page, 'user')).slice(-5));
  const requests = await stubServer(
    page,
    () =>
      run('', {
        id: 'summary',
        kind: 'write',
        style: 'handwriting',
        markdown: '$a = 2k + 1$\n\n$b = 2k + 3$',
        anchor: { regionId: 'frame-1' },
        placement: 'inside',
        width: 'medium',
      }),
    5,
  );

  await ask(page, 'summarize it in the rectangle');
  await page
    .getByRole('region', { name: 'Editor' })
    .getByRole('button', { name: 'Accept', exact: true })
    .click();
  await expect.poll(async () => (await savedStrokes(page, 'ai')).length).toBeGreaterThan(5);

  const [frame] = requests[0]?.canvas.regions ?? [];
  expect(frame).toMatchObject({ id: 'frame-1', content: expect.stringContaining('still empty') });
  const result = edgesOf(await savedStrokes(page, 'ai'));
  expect(result.left).toBeGreaterThan(box.left);
  expect(result.top).toBeGreaterThan(box.top);
  expect(result.bottom).toBeLessThan(box.bottom);

  await ask(page, 'where did you put it?');
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]?.history?.at(-1)?.changes).toEqual([
    { what: expect.stringContaining('inside the drawn frame'), state: 'accepted' },
  ]);
});

test('an answer continues the section it belongs to, in the size of the writing', async ({
  page,
}) => {
  await openEmptyDraft(page);
  await writeDividedPage(page);
  const requests = await stubServer(page, () => nextStep('section-1'), 4);
  await ask(page, 'Go on with the first part');
  await expect(page.getByRole('button', { name: 'Accept', exact: true }).first()).toBeVisible();

  const [{ canvas }] = requests as [(typeof requests)[number]];
  expect(canvas.moreSnapshots).toEqual([]);
  expect(canvas.sections).toHaveLength(2);
  const [first, second] = canvas.sections as [Section, Section];
  expect(first.rect.y + first.rect.height).toBeLessThan(second.rect.y);
  expect(first.freeBelow).toBeGreaterThan(0);
  expect(second.freeBelow).toBeUndefined();

  await page.getByRole('button', { name: 'Accept', exact: true }).first().click();
  await expect.poll(() => savedStrokes(page, 'ai').then(({ length }) => length)).toBeGreaterThan(4);
  const written = await savedStrokes(page, 'user');
  const above = edgesOf(written.slice(16, 32));
  const divider = edgesOf(written.slice(-1));
  const answer = edgesOf(await savedStrokes(page, 'ai'));
  const height = above.bottom - above.top;
  expect(Math.abs(answer.left - above.left)).toBeLessThan(height / 2);
  expect(answer.top - above.bottom).toBeGreaterThan(height / 3);
  expect(answer.top - above.bottom).toBeLessThan(1.5 * height);
  expect((answer.bottom - answer.top) / height).toBeGreaterThan(0.8);
  expect((answer.bottom - answer.top) / height).toBeLessThan(1.3);
  expect(answer.bottom).toBeLessThan(divider.top);
});

test('an older server gets a request without sections', async ({ page }) => {
  await openEmptyDraft(page);
  await writeDividedPage(page);
  const requests = await stubServer(page, ({ canvas }) => nextStep(canvas.regions[0]?.id));
  await ask(page, 'Go on');
  await expect(page.getByRole('button', { name: 'Accept', exact: true }).first()).toBeVisible();
  expect(requests[0]?.canvas).not.toHaveProperty('sections');
});

test('typed answers and notes of marks are as large as the writing', async ({ page }) => {
  await openEmptyDraft(page);
  await writeDividedPage(page);
  await stubServer(page, ({ canvas: { regions } }) => {
    const regionId = regions[0]?.id;
    const typed = { id: 'typed', kind: 'write', style: 'typed', markdown: 'So E is even' };
    const mark = { id: 'mark', kind: 'annotate', style: 'circle', note: 'Sign error' };
    return run(
      '',
      { ...typed, anchor: { regionId }, placement: 'below', width: 'narrow' },
      { ...mark, target: { regionId } },
    );
  });
  await ask(page, 'Is this right?');

  // The capitals are 22 pixels high on the screen, and the screen is far away from the paper.
  for (const text of ['So E is even', 'Sign error']) {
    const line = await block(page, text).getByText(text).boundingBox();
    expect(line?.height).toBeGreaterThan(14);
    expect(line?.height).toBeLessThan(40);
  }
});
