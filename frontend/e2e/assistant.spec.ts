import { expect, test, type Page } from '@playwright/test';
import { run, stubAgent, type RunRequest } from './support/agentApi.ts';
import { block, expectSavedElements, openEmptyDraft, tool } from './support/app.ts';
import { circle, drawWithPen } from './support/input.ts';

const DRAWING = { center: { x: 420, y: 300 }, radius: 60 };
const TITLE = 'Subsets of S = {1, 2}';

/** Answers with a table to the right of whatever the first region is. */
function answerWithTable({ canvas }: RunRequest) {
  return run('All 4 subsets are on the canvas.', {
    id: 'proposal-1',
    kind: 'write',
    title: TITLE,
    markdown: '| Size | Subsets |\n|---|---|\n| 0 | $\\varnothing$ |\n| 2 | $\\{1, 2\\}$ |',
    anchor: { regionId: canvas.regions[0]?.id },
    placement: 'right',
    width: 'medium',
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
