import { expect, type Page } from '@playwright/test';
import {
  API_URL,
  proposeCleanVersion,
  proposeHandwrittenSummary,
  proposeSummary,
  run,
  stubAgent,
  type RunRequest,
} from './support/agentApi.ts';
import { block, expectInk, expectSavedElements, openEmptyDraft, tab, tool } from './support/app.ts';
import { circle, drawWithPen, line } from './support/input.ts';
import { test } from './support/test.ts';

const DRAWING = { center: { x: 420, y: 300 }, radius: 60 };
const SIDEBAR_WIDTH = 248;
const TITLE = 'Subsets of S = {1, 2}';

/** Answers with a table to the right of whatever the first region is. */
function answerWithTable({ canvas }: RunRequest) {
  return run('All 4 subsets are on the canvas.', {
    id: 'proposal-1',
    kind: 'write',
    style: 'typed',
    title: TITLE,
    markdown: '| Size | Subsets |\n|---|---|\n| 0 | $\\varnothing$ |\n| 2 | $\\{1, 2\\}$ |',
    anchor: { regionId: canvas.regions[0]?.id },
    placement: 'right',
    width: 'medium',
  });
}

async function savedElementTypes(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const settle = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const database = await settle(indexedDB.open('innki'));
    const contents = (await settle(
      database.transaction('contents').objectStore('contents').getAll(),
    )) as Array<{
      content: { scene: { elements: Record<string, { type: string }>; order: string[] } };
    }>;
    database.close();
    return contents.flatMap(({ content }) =>
      content.scene.order.map((id) => content.scene.elements[id]?.type ?? ''),
    );
  });
}

async function ask(page: Page, question: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Ask the assistant' }).fill(question);
  await page.getByRole('button', { name: 'Send' }).click();
}

const acceptButton = (page: Page) => page.getByRole('button', { name: 'Accept', exact: true });

test.beforeEach(async ({ page }) => {
  await openEmptyDraft(page);
  await drawWithPen(page, circle(DRAWING.center, DRAWING.radius));
});

test('a result appears next to the ink, and stays once it is accepted', async ({ page }) => {
  const requests = await stubAgent(page, answerWithTable);
  await page.getByRole('button', { name: 'Show assistant' }).click();
  // The sidebar makes room for the assistant, and the page goes along with it.
  await expect(page.getByRole('complementary', { name: 'Sidebar' })).toBeHidden();
  await ask(page, 'List all subsets');

  const result = block(page, TITLE);
  await expect(result).toBeVisible();
  await expect(result.locator('.katex').first()).toBeVisible();
  expect(requests[0]).toMatchObject({
    instruction: 'List all subsets',
    canvas: { focus: 'viewport', regions: [{ id: 'ink-1', kind: 'ink' }] },
  });

  // Close to the drawing, but not on it.
  const box = await result.boundingBox();
  const { center, radius } = DRAWING;
  if (!box) throw new Error('The result is not on the canvas.');
  const gapRight = box.x - (center.x - SIDEBAR_WIDTH + radius);
  const gapBelow = box.y - (center.y + radius);
  expect(Math.max(gapRight, gapBelow)).toBeGreaterThan(0);
  expect(Math.max(gapRight, gapBelow)).toBeLessThan(120);

  await expectSavedElements(page, 1);
  await acceptButton(page).first().click();
  await expect(acceptButton(page)).toHaveCount(0);
  await expectSavedElements(page, 2);

  await page.reload();
  await expect(block(page, TITLE)).toBeVisible();
  await expect(page.getByText('All 4 subsets are on the canvas.')).toBeVisible();
});

test('on a phone the assistant steps aside for a result, also with auto-accept', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubAgent(page, answerWithTable);
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await page.getByRole('button', { name: 'Assistant settings' }).click();
  await page.getByRole('switch', { name: 'Accept new content automatically' }).click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  await ask(page, 'List all subsets');
  await expect(page.getByRole('complementary', { name: 'Assistant' })).toBeHidden();
  await expect(block(page, TITLE)).toBeVisible();
  await expectSavedElements(page, 2);
});

test('accepting is one undo step, and rejecting leaves nothing behind', async ({ page }) => {
  await stubAgent(page, answerWithTable);
  await page.getByRole('button', { name: 'Show assistant' }).click();

  await ask(page, 'List all subsets');
  await acceptButton(page).first().click();
  await tool(page, 'Undo').click();
  await expect(block(page, TITLE)).toHaveCount(0);

  await ask(page, 'Once more');
  await expect(block(page, TITLE)).toBeVisible();
  await page.getByRole('button', { name: 'Reject', exact: true }).first().click();
  await expect(block(page, TITLE)).toHaveCount(0);
  await expect(tool(page, 'Redo')).toBeEnabled();
});

test('cleaning up replaces the handwriting, after comparing both', async ({ page }) => {
  await stubAgent(page, proposeCleanVersion);
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await page.getByRole('button', { name: 'Clean up', exact: true }).click();
  const clean = block(page, 'Clean version');
  await expect(clean).toBeVisible();

  const showOriginal = page.getByRole('button', { name: 'Show the original' });
  await showOriginal.click();
  await expect(clean).toHaveCount(0);
  await showOriginal.click();
  await expect(clean).toBeVisible();

  await expectSavedElements(page, 1);
  await page.getByRole('button', { name: 'Replace', exact: true }).click();
  await page.reload();
  await expect(clean).toBeVisible();
  // The drawing is gone, and the block is all there is.
  await expectSavedElements(page, 1);
});

test('one undo brings back handwriting that was replaced', async ({ page }) => {
  await stubAgent(page, proposeCleanVersion);
  await page.getByRole('button', { name: 'Show assistant' }).click();
  const { center, radius } = DRAWING;
  const onDrawing = { x: center.x - SIDEBAR_WIDTH, y: center.y + radius };
  await page.getByRole('button', { name: 'Clean up', exact: true }).click();
  await page.getByRole('button', { name: 'Replace', exact: true }).click();
  await expectInk(page, onDrawing, false);
  await tool(page, 'Undo').click();
  await expect(block(page, 'Clean version')).toHaveCount(0);
  await expectInk(page, onDrawing);
});

test('a new canvas is offered in the thread, and opens in a tab', async ({ page }) => {
  await stubAgent(page, proposeSummary);
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await ask(page, 'Put a summary on a new canvas');
  const card = page.getByRole('article', { name: 'New draft: Summary' });
  await card.getByRole('button', { name: 'Discard' }).click();
  await expect(card).toHaveCount(0);

  await ask(page, 'Once more');
  await card.getByRole('button', { name: 'Create' }).click();
  await expect(tab(page, 'Summary')).toHaveAttribute('aria-selected', 'true');
  await expect(block(page, 'Two lines')).toBeVisible();
  await expect(card).toHaveCount(0);
  // The original drawing and the two sections.
  await expectSavedElements(page, 3);
});

test('with auto-accept, a new canvas is created and the user is told where', async ({ page }) => {
  await stubAgent(page, proposeSummary);
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await page.getByRole('button', { name: 'Assistant settings' }).click();
  await page.getByRole('switch', { name: 'Accept new content automatically' }).click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await ask(page, 'Put a summary on a new canvas');

  const notice = page.getByRole('region', { name: 'Notifications' });
  await expect(notice).toContainText('Created “Summary”');
  await expect(tab(page, 'Untitled')).toHaveAttribute('aria-selected', 'true');
  await notice.getByRole('button', { name: 'Open' }).click();
  await expect(tab(page, 'Summary')).toHaveAttribute('aria-selected', 'true');
});

test('the assistant can read the whole canvas, also what is off screen', async ({ page }) => {
  const requests = await stubAgent(page, () => run('A circle and a line.'));
  await page.mouse.move(600, 500);
  await page.mouse.wheel(0, 2400);
  await drawWithPen(page, line({ x: 360, y: 450 }, { x: 480, y: 450 }));
  // The paper ends a screen after the notes, so only the line has made room to leave the circle.
  await page.mouse.wheel(0, 2400);
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await page.getByRole('button', { name: 'Looks at: Visible area' }).click();
  await page.getByRole('menuitemradio', { name: 'Whole canvas' }).click();
  await ask(page, 'Summarize');
  await expect(page.getByText('A circle and a line.')).toBeVisible();
  const { moreSnapshots, isComplete, regions } = requests[0]?.canvas ?? {};
  expect(moreSnapshots).toHaveLength(1);
  expect(isComplete).toBe(true);
  expect(regions?.map(({ image }) => image)).toEqual([0, 1]);
});

test('a question about a selection is answered right there', async ({ page }) => {
  const requests = await stubAgent(page, () => run('This is a circle.'));
  await tool(page, 'Lasso').click();
  await drawWithPen(page, circle(DRAWING.center, DRAWING.radius + 30));
  await page.getByRole('button', { name: 'Ask AI' }).click();
  const popover = page.getByRole('dialog', { name: 'Ask about the selection' });
  await popover.getByRole('button', { name: 'Explain' }).click();

  await expect(popover.getByText('This is a circle.')).toBeVisible();
  expect(requests[0]?.canvas).toMatchObject({
    documentTitle: 'Untitled',
    focus: 'selection',
    regions: [{ id: 'ink-1', selected: true }],
  });
});

test('in a split, the assistant works on the document that was used last', async ({ page }) => {
  const requests = await stubAgent(page, () => run('A circle and a line.'));
  await page.getByRole('button', { name: 'Split right' }).click();
  const right = page.getByRole('region', { name: 'Right editor' });
  await right.getByRole('button', { name: 'New draft' }).click();
  await expect(right.getByRole('tab', { name: 'Untitled 2' })).toBeVisible();

  await drawWithPen(page, line({ x: 360, y: 450 }, { x: 480, y: 450 }));
  // The button is above the right document, but opening the assistant is not a switch to it.
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await ask(page, 'What is this?');
  await expect(page.getByText('A circle and a line.')).toBeVisible();
  expect(requests[0]?.canvas.documentTitle).toBe('Untitled');
});

test('a failed run says why and can be tried again', async ({ page }) => {
  let attempts = 0;
  await stubAgent(page, (request) => {
    attempts += 1;
    if (attempts > 1) return answerWithTable(request);
    return [{ type: 'run.failed', error: { code: 'rate_limited', message: 'Too busy.' } }];
  });
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await ask(page, 'List all subsets');
  await expect(page.getByRole('alert')).toContainText('Too busy.');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(block(page, TITLE)).toBeVisible();
});

test('a handwritten answer defaults to ink strokes and undoes in one step', async ({ page }) => {
  const requests = await stubAgent(page, ({ canvas }) =>
    run('Written by hand.', {
      id: 'hand-1',
      kind: 'write',
      style: 'handwriting',
      markdown: 'f(x) = x + 1',
      anchor: { regionId: canvas.regions[0]?.id },
      placement: 'right',
      width: 'narrow',
    }),
  );
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await ask(page, 'Write f(x) = x + 1');

  await expect(acceptButton(page).first()).toBeVisible();
  expect(requests[0]).toMatchObject({
    answerStyle: 'handwriting',
    canvas: { scope: 'visible' },
  });
  await expect(page.locator('[data-element-id] .katex')).toHaveCount(0);

  await acceptButton(page).first().click();
  await expect(acceptButton(page)).toHaveCount(0);
  await expect
    .poll(async () => {
      const types = await savedElementTypes(page);
      return types.length > 1 && types.every((type) => type === 'stroke');
    })
    .toBe(true);

  await tool(page, 'Undo').click();
  await expectSavedElements(page, 1);
});

test('a handwritten new draft contains ink strokes instead of typed blocks', async ({ page }) => {
  await stubAgent(page, proposeHandwrittenSummary);
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await ask(page, 'Summarize in handwriting on a new canvas');

  const card = page.getByRole('article', { name: 'New draft: Handwritten summary' });
  await card.getByRole('button', { name: 'Create' }).click();
  await expect(tab(page, 'Handwritten summary')).toHaveAttribute('aria-selected', 'true');
  await expect(card).toHaveCount(0);
  await expect
    .poll(async () => {
      const types = await savedElementTypes(page);
      return types.length > 2 && types.every((type) => type === 'stroke');
    })
    .toBe(true);
});

test('redoing a pending result replaces it in place instead of duplicating it', async ({
  page,
}) => {
  let step = 0;
  await stubAgent(page, ({ canvas }) => {
    step += 1;
    if (step === 1) return answerWithTable({ version: 3, instruction: '', canvas });
    const pendingId = canvas.regions.find((region) => region.pending)?.id;
    if (!pendingId) throw new Error('Expected a pending region in the second request.');
    return run('Redone by hand.', {
      id: 'proposal-2',
      kind: 'replace',
      style: 'handwriting',
      regionIds: [pendingId],
      markdown: 'f(x) = 2x',
    });
  });

  await page.getByRole('button', { name: 'Show assistant' }).click();
  await ask(page, 'List all subsets');
  await expect(block(page, TITLE)).toBeVisible();

  await ask(page, 'No, write it by hand');
  await expect(page.getByText('Redone by hand.')).toBeVisible();
  await expect(block(page, TITLE)).toHaveCount(0);
  // One Accept button on the canvas pill and one in the assistant's pending bar.
  await expect(acceptButton(page)).toHaveCount(2);
  await acceptButton(page).first().click();
  await expect(acceptButton(page)).toHaveCount(0);
  await expect
    .poll(async () => {
      const types = await savedElementTypes(page);
      return types.length > 1 && types.every((type) => type === 'stroke');
    })
    .toBe(true);
});

test('keeps multiple conversations per document, switches between them and deletes one', async ({
  page,
}) => {
  await stubAgent(page, ({ instruction }) =>
    run(instruction.includes('first') ? 'Reply one.' : 'Reply two.'),
  );
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await ask(page, 'My first question');
  await expect(page.getByText('Reply one.')).toBeVisible();

  await page.getByRole('button', { name: 'New conversation' }).click();
  await ask(page, 'My second question');
  await expect(page.getByText('Reply two.')).toBeVisible();
  await expect(page.getByText('Reply one.')).toHaveCount(0);

  await page.getByRole('button', { name: /Conversations:/ }).click();
  await page.getByRole('button', { name: /^My first question/ }).click();
  await expect(page.getByText('Reply one.')).toBeVisible();

  await page.getByRole('button', { name: /Conversations:/ }).click();
  await page.getByRole('button', { name: 'Delete “My second question”' }).click();
  await page
    .getByRole('dialog', { name: 'Delete this conversation?' })
    .getByRole('button', { name: 'Delete' })
    .click();

  await page.getByRole('button', { name: /Conversations:/ }).click();
  await expect(page.getByRole('button', { name: /^My second question/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^My first question/ })).toBeVisible();
});

async function savedElementsByAuthor(page: Page): Promise<
  Array<{
    id: string;
    author: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }>
> {
  return page.evaluate(async () => {
    const settle = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const database = await settle(indexedDB.open('innki'));
    const contents = (await settle(
      database.transaction('contents').objectStore('contents').getAll(),
    )) as Array<{
      content: {
        scene: {
          elements: Record<
            string,
            { id: string; author: string; x: number; y: number; width: number; height: number }
          >;
          order: string[];
        };
      };
    }>;
    database.close();
    return contents.flatMap(({ content }) =>
      content.scene.order.flatMap((id) => {
        const element = content.scene.elements[id];
        return element
          ? [
              {
                id: element.id,
                author: element.author,
                x: element.x,
                y: element.y,
                width: element.width,
                height: element.height,
              },
            ]
          : [];
      }),
    );
  });
}

function rectPath(x1: number, y1: number, x2: number, y2: number): Array<{ x: number; y: number }> {
  return [
    ...line({ x: x1, y: y1 }, { x: x2, y: y1 }, 8),
    ...line({ x: x2, y: y1 }, { x: x2, y: y2 }, 8),
    ...line({ x: x2, y: y2 }, { x: x1, y: y2 }, 8),
    ...line({ x: x1, y: y2 }, { x: x1, y: y1 }, 8),
  ];
}

test('writes handwritten content inside a hand-drawn rectangle', async ({ page }) => {
  await drawWithPen(page, rectPath(340, 420, 740, 600));
  await expectSavedElements(page, 2);
  const userRect = (await savedElementsByAuthor(page))
    .filter((el) => el.author === 'user')
    .reduce((lowest, current) => (current.y > lowest.y ? current : lowest));

  await stubAgent(page, ({ canvas }) => {
    const rectRegion = canvas.regions.reduce((lowest, current) =>
      current.rect.y > lowest.rect.y ? current : lowest,
    );
    return run('', {
      id: 'inside-1',
      kind: 'write',
      style: 'handwriting',
      markdown: 'Soft winds blow\nacross the hill',
      anchor: { regionId: rectRegion.id },
      placement: 'inside',
      width: 'medium',
    });
  });

  await page.getByRole('button', { name: 'Show assistant' }).click();
  await ask(page, 'write a poem inside the box');
  await acceptButton(page).first().click();
  await expect(acceptButton(page)).toHaveCount(0);

  await expect
    .poll(async () => {
      const ai = (await savedElementsByAuthor(page)).filter((el) => el.author === 'ai');
      return (
        ai.length > 0 &&
        ai.every(
          (b) =>
            b.x > userRect.x &&
            b.y > userRect.y &&
            b.x + b.width < userRect.x + userRect.width &&
            b.y + b.height < userRect.y + userRect.height,
        )
      );
    })
    .toBe(true);
});

test('moves accepted handwritten text inside a drawn rectangle as one undo step', async ({
  page,
}) => {
  await drawWithPen(page, line({ x: 300, y: 380 }, { x: 370, y: 400 }, 6));
  await drawWithPen(page, rectPath(280, 420, 560, 590));
  await expectSavedElements(page, 3);
  const userRect = (await savedElementsByAuthor(page))
    .filter((el) => el.author === 'user')
    .reduce((widest, current) => (current.width > widest.width ? current : widest));

  let step = 0;
  await stubAgent(page, ({ canvas }) => {
    step += 1;
    const rectRegion = canvas.regions.reduce((tallest, current) =>
      current.rect.height > tallest.rect.height ? current : tallest,
    );
    if (step === 1) {
      return run('', {
        id: 'poem-1',
        kind: 'write',
        style: 'handwriting',
        markdown: 'Sun climbs slow\nwind is still',
        anchor: { regionId: rectRegion.id },
        placement: 'right',
        width: 'narrow',
      });
    }
    // Next to the rectangle, there is not enough room for it on the screen.
    const poemRegion = canvas.regions.reduce((lowest, current) =>
      current.rect.y > lowest.rect.y ? current : lowest,
    );
    return run('', {
      id: 'move-1',
      kind: 'move',
      regionIds: [poemRegion.id],
      anchor: { regionId: rectRegion.id },
      placement: 'inside',
    });
  });

  await page.getByRole('button', { name: 'Show assistant' }).click();
  await ask(page, 'write a poem');
  await acceptButton(page).first().click();
  await expect(acceptButton(page)).toHaveCount(0);

  let beforeMove: Array<{ id: string; x: number; y: number; width: number; height: number }> = [];
  const overlapsRect = (b: { x: number; y: number; width: number; height: number }) =>
    b.x < userRect.x + userRect.width &&
    b.x + b.width > userRect.x &&
    b.y < userRect.y + userRect.height &&
    b.y + b.height > userRect.y;

  await expect
    .poll(async () => {
      beforeMove = (await savedElementsByAuthor(page)).filter((el) => el.author === 'ai');
      return beforeMove.length > 0 && beforeMove.every((b) => !overlapsRect(b));
    })
    .toBe(true);

  await ask(page, 'move that poem inside the box');
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Move', exact: true })).toHaveCount(0);

  await expect
    .poll(async () => {
      const moved = (await savedElementsByAuthor(page)).filter((el) => el.author === 'ai');
      return (
        moved.length === beforeMove.length &&
        moved.every(
          (b) =>
            b.x > userRect.x &&
            b.y > userRect.y &&
            b.x + b.width < userRect.x + userRect.width &&
            b.y + b.height < userRect.y + userRect.height,
        )
      );
    })
    .toBe(true);

  await tool(page, 'Undo').click();
  await expect
    .poll(async () => {
      const undone = (await savedElementsByAuthor(page)).filter((el) => el.author === 'ai');
      const byId = new Map(beforeMove.map((el) => [el.id, el]));
      return (
        undone.length === beforeMove.length &&
        undone.every((b) => {
          const orig = byId.get(b.id);
          return orig !== undefined && Math.abs(b.x - orig.x) < 1 && Math.abs(b.y - orig.y) < 1;
        })
      );
    })
    .toBe(true);
});

test('replaces a handwritten poem inside a rectangle with multicolored words and keeps it inside', async ({
  page,
}) => {
  await drawWithPen(page, line({ x: 340, y: 380 }, { x: 410, y: 400 }, 6));
  await drawWithPen(page, rectPath(300, 420, 740, 610));
  await expectSavedElements(page, 3);
  const userRect = (await savedElementsByAuthor(page))
    .filter((el) => el.author === 'user')
    .reduce((widest, current) => (current.width > widest.width ? current : widest));

  let step = 0;
  await stubAgent(page, ({ canvas }) => {
    step += 1;
    const rectRegion = canvas.regions.reduce((widest, current) =>
      current.rect.width > widest.rect.width ? current : widest,
    );
    if (step === 1) {
      return run('', {
        id: 'poem-1',
        kind: 'write',
        style: 'handwriting',
        markdown: 'Sun climbs slow  \nwind is still',
        anchor: { regionId: rectRegion.id },
        placement: 'inside',
        width: 'medium',
      });
    }
    const poemRegion = canvas.regions.find(
      (region) => region.id !== rectRegion.id && region.rect.y > rectRegion.rect.y,
    );
    if (!poemRegion) throw new Error('Expected the accepted poem region inside the rectangle.');
    return run('', {
      id: 'color-1',
      kind: 'replace',
      style: 'handwriting',
      regionIds: [poemRegion.id],
      markdown:
        '\\textcolor{red}{Sun} \\textcolor{#3cb44b}{climbs} \\textcolor{blue}{slow}  \n' +
        '\\textcolor{purple}{wind} \\textcolor{orange}{is} \\textcolor{gold}{still}',
    });
  });

  await page.getByRole('button', { name: 'Show assistant' }).click();
  await ask(page, 'write a poem inside the box');
  await acceptButton(page).first().click();
  await expect(acceptButton(page)).toHaveCount(0);

  const readAi = () =>
    page.evaluate(async () => {
      const settle = <T>(request: IDBRequest<T>) =>
        new Promise<T>((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const database = await settle(indexedDB.open('innki'));
      const contents = (await settle(
        database.transaction('contents').objectStore('contents').getAll(),
      )) as Array<{
        content: {
          scene: {
            elements: Record<
              string,
              {
                author: string;
                color?: string;
                x: number;
                y: number;
                width: number;
                height: number;
              }
            >;
            order: string[];
          };
        };
      }>;
      database.close();
      return contents.flatMap(({ content }) =>
        content.scene.order.flatMap((id) => {
          const element = content.scene.elements[id];
          return element?.author === 'ai' ? [element] : [];
        }),
      );
    });

  await expect
    .poll(async () => {
      const ai = await readAi();
      return ai.length > 0 && new Set(ai.map((el) => el.color)).size === 1;
    })
    .toBe(true);

  await ask(page, 'make every word a different color');
  await page.getByRole('button', { name: 'Replace', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Replace', exact: true })).toHaveCount(0);

  await expect
    .poll(async () => {
      const ai = await readAi();
      const colors = new Set(ai.map((el) => el.color));
      const allInside = ai.every(
        (b) =>
          b.x > userRect.x &&
          b.y > userRect.y &&
          b.x + b.width < userRect.x + userRect.width &&
          b.y + b.height < userRect.y + userRect.height,
      );
      return ai.length > 0 && colors.size >= 5 && allInside;
    })
    .toBe(true);

  await tool(page, 'Undo').click();
  await expect
    .poll(async () => {
      const ai = await readAi();
      const allInside = ai.every(
        (b) =>
          b.x > userRect.x &&
          b.y > userRect.y &&
          b.x + b.width < userRect.x + userRect.width &&
          b.y + b.height < userRect.y + userRect.height,
      );
      return ai.length > 0 && new Set(ai.map((el) => el.color)).size === 1 && allInside;
    })
    .toBe(true);
});

test('connects an OpenAI key and chooses a model from the account', async ({ page }) => {
  await stubAgent(page, () => run('OK'));
  await page.route(`${API_URL}/api/own-models/openai`, async (route) => {
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET, OPTIONS',
    };
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    await route.fulfill({
      headers: cors,
      json: { models: [{ id: 'gpt-4o', label: 'GPT-4o' }] },
    });
  });

  await page.getByRole('button', { name: 'Show assistant' }).click();
  await page.getByRole('button', { name: 'Assistant settings' }).click();
  await page.getByRole('button', { name: 'Paste a key' }).click();
  await page.getByLabel('API key').fill('sk-test-1234567890');
  await page.getByLabel('Provider').selectOption('openai');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();

  await page.getByRole('option', { name: /GPT-4o/ }).click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Model: gpt-4o' })).toBeVisible();
});
