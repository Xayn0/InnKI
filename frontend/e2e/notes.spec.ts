/** Questions about one document that use another one. */
import { expect, type Page } from '@playwright/test';
import { run, stubAgent, type RunRequest } from './support/agentApi.ts';
import { createDraft, expectSavedElements, openEmptyDraft, tab, tool } from './support/app.ts';
import { createPdf } from './support/createPdf.ts';
import { addFiles, openFolders, openLibrary, row } from './support/explorer.ts';
import { circle, drawWithPen, line } from './support/input.ts';
import { test } from './support/test.ts';

const PROTOCOL_VERSION = 4;
const answerAll = () => run('As in Lecture 4.');

const question = (page: Page) => page.getByRole('textbox', { name: 'Ask the assistant' });
const picker = (page: Page) => page.getByRole('dialog', { name: 'Use another note' });
const chips = (page: Page) => page.getByRole('list', { name: 'Other notes for this conversation' });

/** A lecture with a circle on it, which was closed before the exercise with a line was opened. */
async function openExercise(page: Page): Promise<void> {
  await openLibrary(page, ['Algebra/', ['Lecture 4', 'Lecture 5'], 'Sheet 5']);
  await openFolders(page, 'Algebra');
  await row(page, 'Lecture 4').click();
  await expect(tab(page, 'Lecture 4')).toBeVisible();
  // Its tab is there before its content.
  await expect(page.getByRole('application', { name: 'Canvas' })).toBeVisible();
  await drawWithPen(page, circle({ x: 500, y: 300 }, 60));
  await expectSavedElements(page, 1);
  await page.keyboard.press('Alt+w');
  await row(page, 'Sheet 5').click();
  await expect(page.getByRole('application', { name: 'Canvas' })).toBeVisible();
  await drawWithPen(page, line({ x: 400, y: 400 }, { x: 600, y: 420 }));
  await expectSavedElements(page, 2);
}

/** Everything that is stored about a document. */
function storedDocument(page: Page, id: string): Promise<string> {
  return page.evaluate(async (documentId) => {
    const settle = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const database = await settle(indexedDB.open('innki'));
    const stores = database.transaction(['documents', 'contents']);
    const stored = await Promise.all([
      settle(stores.objectStore('documents').get(documentId)),
      settle(stores.objectStore('contents').get(documentId)),
    ]);
    database.close();
    return JSON.stringify(stored);
  }, id);
}

/** The size of a picture and the share of its pixels that are dark. */
function readPicture(page: Page, base64: string): Promise<{ width: number; ink: number }> {
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes]));
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D canvas');
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    const dark = pixels.filter((value, index) => index % 4 === 0 && value < 100).length;
    return { width: image.width, ink: dark / (pixels.length / 4) };
  }, base64);
}

test('an @ in the question brings another note along, and changes nothing about it', async ({
  page,
}) => {
  const requests = await stubAgent(page, answerAll, PROTOCOL_VERSION);
  await openExercise(page);
  const before = await storedDocument(page, 'Lecture 4');
  await page.getByRole('button', { name: 'Show assistant' }).click();

  await question(page).pressSequentially('Solve this as in @');
  await expect(picker(page)).toBeVisible();
  await expect(picker(page).getByRole('option')).toHaveCount(2);
  await page.keyboard.type('4');
  await expect(picker(page).getByRole('option')).toHaveText(['Lecture 4Notebook / Algebra']);
  await page.keyboard.press('Enter');
  await expect(picker(page)).toBeHidden();
  await expect(question(page)).toHaveValue('Solve this as in Lecture 4');
  await expect(chips(page).getByRole('listitem')).toHaveText(['Lecture 4']);
  await page.keyboard.type(', please');
  await page.keyboard.press('Enter');

  await expect(page.getByText('As in Lecture 4.')).toBeVisible();
  const [request] = requests;
  expect(request?.instruction).toBe('Solve this as in Lecture 4, please');
  expect(request?.library).toEqual([]);
  expect(request?.notes).toMatchObject([{ title: 'Lecture 4', kind: 'draft', isComplete: true }]);
  const [picture] = request?.notes?.[0]?.snapshots ?? [];
  const { ink } = await readPicture(page, picture?.imageBase64 ?? '');
  expect(ink).toBeGreaterThan(0.001);
  expect(await storedDocument(page, 'Lecture 4')).toBe(before);

  // The note stays for the next question, until the user takes it away.
  await question(page).fill('And now?');
  await page.keyboard.press('Enter');
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]?.notes).toHaveLength(1);
  await page.getByRole('button', { name: 'Remove Lecture 4' }).click();
  await expect(chips(page)).toBeHidden();
  await question(page).fill('Without it?');
  await page.keyboard.press('Enter');
  await expect.poll(() => requests.length).toBe(3);
  expect(requests[2]?.notes).toEqual([]);
});

test('a question about a selection uses the same notes as the panel', async ({ page }) => {
  const requests = await stubAgent(page, answerAll, PROTOCOL_VERSION);
  await openExercise(page);
  await tool(page, 'Lasso').click();
  await drawWithPen(page, circle({ x: 500, y: 410 }, 150));
  await page.getByRole('button', { name: 'Ask AI' }).click();
  const popover = page.getByRole('dialog', { name: 'Ask about the selection' });
  await popover.getByRole('button', { name: 'Use another note' }).tap();
  await picker(page).getByRole('option', { name: 'Lecture 4' }).tap();
  // The dialog had the focus, but the question it was opened from is still there.
  await expect(chips(page).getByRole('listitem')).toHaveText(['Lecture 4']);
  await popover.getByRole('button', { name: 'Explain' }).click();
  await expect(popover.getByText('As in Lecture 4.')).toBeVisible();
  expect(requests[0]?.notes).toHaveLength(1);

  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await expect(chips(page).getByRole('listitem')).toHaveText(['Lecture 4']);
});

test('with the switch on, the assistant opens a note by itself', async ({ page }) => {
  const answer = ({ notes = [], library = [] }: RunRequest) => {
    if (notes.length > 0) return answerAll();
    const lecture = library.find(({ title }) => title === 'Lecture 4');
    if (!lecture) return run('I know no lecture.');
    return [
      { type: 'run.started', runId: 'run-1', model: { id: 'claude-opus-5-6', label: 'Claude' } },
      { type: 'notes.requested', noteIds: [lecture.id] },
    ];
  };
  const requests = await stubAgent(page, answer, PROTOCOL_VERSION);
  await openExercise(page);
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await question(page).fill('Solve this with the method from my lecture');
  await page.keyboard.press('Enter');
  await expect(page.getByText('I know no lecture.')).toBeVisible();

  await page.getByRole('button', { name: 'Use another note' }).click();
  const looksIntoNotes = picker(page).getByRole('switch', { name: 'Look into my other notes' });
  await expect(looksIntoNotes).not.toBeChecked();
  await looksIntoNotes.click();
  await expect(looksIntoNotes).toBeChecked();
  await page.keyboard.press('Escape');
  await question(page).fill('Try again');
  await page.keyboard.press('Enter');
  await expect(page.getByText('As in Lecture 4.')).toBeVisible();

  expect(requests).toHaveLength(3);
  const titles = requests[1]?.library?.map(({ title, folder }) => [title, folder]);
  expect(titles).toContainEqual(['Lecture 4', 'Notebook / Algebra']);
  expect(titles).not.toContainEqual(['Sheet 5', undefined]);
  expect(requests[2]).toMatchObject({ instruction: 'Try again', notes: [{ title: 'Lecture 4' }] });
  expect(requests[2]?.library).toBeUndefined();
  const thread = page.getByRole('log', { name: 'Conversation' });
  await expect(thread.getByText('Try again', { exact: true })).toHaveCount(1);
  await thread.getByText('1 step').click();
  await expect(thread.getByText('Reading Lecture 4')).toBeVisible();
});

test('a PDF brings its words and the page that the user saw last', async ({ page }) => {
  const requests = await stubAgent(page, answerAll, PROTOCOL_VERSION);
  await openEmptyDraft(page);
  const chooser = page.waitForEvent('filechooser');
  await addFiles(page, 'Upload PDF');
  await (
    await chooser
  ).setFiles({
    name: 'Script.pdf',
    mimeType: 'application/pdf',
    buffer: createPdf([['Lemma 1', 'Every even number is a sum.'], ['Lemma 2']]),
  });
  await expect(tab(page, 'Script')).toHaveAttribute('aria-selected', 'true');
  await createDraft(page, 'Untitled 2');
  await drawWithPen(page, line({ x: 400, y: 400 }, { x: 600, y: 420 }));

  await page.getByRole('button', { name: 'Show assistant' }).click();
  await page.getByRole('button', { name: 'Use another note' }).click();
  await picker(page).getByRole('option', { name: 'Script' }).click();
  await question(page).fill('Which lemma helps?');
  await page.keyboard.press('Enter');
  await expect(page.getByText('As in Lecture 4.')).toBeVisible();

  const [note] = requests[0]?.notes ?? [];
  expect(note).toMatchObject({ title: 'Script', kind: 'pdf', isComplete: true });
  expect(note?.text).toMatch(/\[Page 1\]\nLemma 1\s+Every even number is a sum\.\s+\[Page 2\]/);
  const { width, ink } = await readPicture(page, note?.snapshots[0]?.imageBase64 ?? '');
  expect(width).toBeGreaterThan(700);
  expect(ink).toBeGreaterThan(0.0005);
});
