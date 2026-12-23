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
  // The sidebar makes room for the assistant, but the drawing stays where it is.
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
  const gapRight = box.x - (center.x + radius);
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
  const onDrawing = { x: DRAWING.center.x, y: DRAWING.center.y + DRAWING.radius };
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
    if (step === 1) return answerWithTable({ version: 2, instruction: '', canvas });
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
