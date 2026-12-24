/** Exporting a document as a PDF or a picture. The files are opened again and looked into. */
import { readFile } from 'node:fs/promises';
import { PDFDocument } from '@cantoo/pdf-lib';
import { expect, type Page } from '@playwright/test';
import { expectSavedElements, openEmptyDraft, tool } from './support/app.ts';
import { createPdf } from './support/createPdf.ts';
import { addFiles } from './support/explorer.ts';
import { drawWithPen, line } from './support/input.ts';
import { test } from './support/test.ts';

const STROKE = line({ x: 500, y: 300 }, { x: 640, y: 320 });
const SHEET = createPdf([
  ['Problem 1', 'Let S = {1, 2, 3}. List all subsets of S.'],
  ['Problem 2', 'Prove that the sum of two even numbers is even.'],
]);

async function downloaded(page: Page, start: () => Promise<void>) {
  const download = page.waitForEvent('download');
  await start();
  const file = await download;
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

async function fromCanvasMenu(page: Page, entry: string): Promise<void> {
  await page.getByRole('button', { name: 'Canvas options' }).click();
  await page.getByRole('menuitem', { name: entry }).click();
}

/** What pdf.js reads from a PDF: per page its size, its text, and what it draws. */
async function readPdf(bytes: Buffer) {
  const { getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const document = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  return Promise.all(
    Array.from({ length: document.numPages }, async (_, index) => {
      const page = await document.getPage(index + 1);
      const { width, height } = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      const { fnArray } = await page.getOperatorList();
      return {
        width: Math.round(width),
        height: Math.round(height),
        text: items.map((item) => ('str' in item ? item.str : '')).join(' '),
        hasPaths: fnArray.includes(OPS.constructPath),
        hasImages: fnArray.includes(OPS.paintImageXObject),
      };
    }),
  );
}

async function uploadPdf(page: Page, buffer: Buffer): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await addFiles(page, 'Upload PDF');
  await (await chooser).setFiles({ name: 'Sheet.pdf', mimeType: 'application/pdf', buffer });
  await expect(page.getByRole('tab', { name: 'Sheet', exact: true })).toBeVisible();
}

test('a draft becomes an A4 page with ink as paths and typed text as a picture', async ({
  page,
}) => {
  await openEmptyDraft(page);
  await drawWithPen(page, STROKE);
  await tool(page, 'Text').click();
  await page.mouse.click(500, 450);
  await page.keyboard.type('Therefore $x^2 \\ge 0$');
  await page.keyboard.press('Escape');
  await expectSavedElements(page, 2);

  const { name, bytes } = await downloaded(page, () => fromCanvasMenu(page, 'Export as PDF'));

  expect(name).toBe('Untitled.pdf');
  expect(await readPdf(bytes)).toEqual([
    { width: 595, height: 842, text: '', hasPaths: true, hasImages: true },
  ]);
  await expect(page.getByText('Saved “Untitled.pdf”')).toBeVisible();
});

test('the notes on a PDF are exported onto its pages, whose text stays text', async ({ page }) => {
  await openEmptyDraft(page);
  await uploadPdf(page, SHEET);
  await drawWithPen(page, line({ x: 600, y: 600 }, { x: 750, y: 600 }));
  await expectSavedElements(page, 3);

  // From the explorer, where a PDF offers no picture of all its pages.
  await page.getByRole('button', { name: 'More for Sheet' }).click();
  await expect(page.getByRole('menuitem', { name: 'Export as picture' })).toHaveCount(0);
  const { bytes } = await downloaded(page, () =>
    page.getByRole('menuitem', { name: 'Export as PDF' }).click(),
  );

  const [first, second] = await readPdf(bytes);
  expect(first).toMatchObject({ width: 612, height: 792, hasPaths: true });
  expect(first?.text).toContain('List all subsets of S.');
  expect(second).toMatchObject({ hasPaths: false });
});

test.describe('in the dark theme', () => {
  test.use({ colorScheme: 'dark' });

  test('a picture shows dark ink on white', async ({ page }) => {
    await openEmptyDraft(page);
    await drawWithPen(page, STROKE);
    await expectSavedElements(page, 1);

    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').fill('Export as picture');
    const { name, bytes } = await downloaded(page, () => page.keyboard.press('Enter'));

    expect(name).toBe('Untitled.png');
    const colors = await page.evaluate(async (base64) => {
      const data = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
      const image = await createImageBitmap(new Blob([data], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('No 2D canvas');
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, image.width, image.height).data;
      const reds = pixels.filter((_, index) => index % 4 === 0);
      return { corner: reds[0], darkest: reds.reduce((least, red) => Math.min(least, red), 255) };
    }, bytes.toString('base64'));
    expect(colors.corner).toBe(255);
    expect(colors.darkest).toBeLessThan(60);
  });
});

test('a selection is copied as a picture', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Playwright cannot let other browsers use the clipboard.');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openEmptyDraft(page);
  await drawWithPen(page, STROKE);
  await tool(page, 'Lasso').click();
  const corners = [
    { x: 470, y: 270 },
    { x: 670, y: 270 },
    { x: 670, y: 350 },
    { x: 470, y: 350 },
  ];
  const loop = corners.flatMap((from, index) => line(from, corners[(index + 1) % 4] ?? from));
  await drawWithPen(page, loop);

  await page.getByRole('button', { name: 'Copy as picture' }).click();

  await expect(page.getByText('Copied as a picture')).toBeVisible();
  const types = await page.evaluate(async () =>
    (await navigator.clipboard.read()).flatMap((item) => item.types),
  );
  expect(types).toContain('image/png');
});

test('an export can be cancelled', async ({ page }) => {
  await openEmptyDraft(page);
  await drawWithPen(page, STROKE);
  await expectSavedElements(page, 1);
  // Presses Cancel as soon as it is there, which is before the PDF can be ready.
  await page.evaluate(() => {
    new MutationObserver((_, observer) => {
      const buttons = [...document.querySelectorAll('button')];
      const cancel = buttons.find((button) => button.textContent === 'Cancel');
      if (!cancel) return;
      observer.disconnect();
      cancel.click();
    }).observe(document.body, { childList: true, subtree: true });
  });
  let downloads = 0;
  page.on('download', () => (downloads += 1));

  await fromCanvasMenu(page, 'Export as PDF');
  await expect(page.getByText('Exporting “Untitled”…')).toHaveCount(0);
  // The next export works, and it is the only one that arrives.
  await downloaded(page, () => fromCanvasMenu(page, 'Export as PDF'));

  expect(downloads).toBe(1);
});

test('a protected PDF is refused with the reason', async ({ page }) => {
  const protectedSheet = await PDFDocument.load(SHEET);
  protectedSheet.encrypt({ ownerPassword: 'teacher', userPassword: '' });
  await openEmptyDraft(page);
  await uploadPdf(page, Buffer.from(await protectedSheet.save()));

  await page.getByRole('tab', { name: 'Sheet', exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Export as PDF' }).click();

  await expect(page.getByText('This PDF is protected against changes')).toBeVisible();
});
