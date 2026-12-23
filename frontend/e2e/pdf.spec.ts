import { expect } from '@playwright/test';
import { run, stubAgent } from './support/agentApi.ts';
import { expectInk, expectSavedElements, openEmptyDraft, tab } from './support/app.ts';
import { createPdf } from './support/createPdf.ts';
import { drawWithPen, line } from './support/input.ts';
import { test } from './support/test.ts';

const SHEET = {
  name: 'Problem sheet.pdf',
  mimeType: 'application/pdf',
  buffer: createPdf([
    ['Problem 1', 'Let S = {1, 2, 3}. List all subsets of S.'],
    ['Problem 2', 'Prove that the sum of two even numbers is even.'],
  ]),
};
/** Blank paper on the first page, well below its text. */
const STROKE = line({ x: 600, y: 600 }, { x: 750, y: 600 });
const ON_STROKE = { x: 670, y: 600 };

test('a PDF opens, takes ink and keeps it', async ({ page }) => {
  const requests = await stubAgent(page, () => run('It has eight subsets.'));
  await openEmptyDraft(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload PDF' }).click();
  await (await chooser).setFiles(SHEET);
  await expect(tab(page, 'Problem sheet')).toHaveAttribute('aria-selected', 'true');

  // The heading of the first page, painted by pdf.js.
  const canvas = page.getByRole('application', { name: 'Canvas' });
  await expect(canvas).toBeVisible();
  await expectInk(page, { x: 395, y: 220 });

  await drawWithPen(page, STROKE);
  await expectInk(page, ON_STROKE);
  await expectSavedElements(page, 3);

  await page.reload();
  await expectInk(page, { x: 395, y: 220 });
  await expectInk(page, ON_STROKE);

  await page.getByRole('button', { name: 'Show assistant' }).click();
  await page.getByRole('textbox', { name: 'Ask the assistant' }).fill('How many subsets?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('It has eight subsets.')).toBeVisible();
  expect(requests[0]?.canvas.pdfText).toContain('List all subsets of S.');
});

test('a file that is not a PDF is refused with a reason', async ({ page }) => {
  await openEmptyDraft(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload PDF' }).click();
  const buffer = Buffer.from('Just some text');
  await (await chooser).setFiles({ ...SHEET, buffer });
  await expect(page.getByText('Could not add “Problem sheet.pdf”')).toBeVisible();
});
