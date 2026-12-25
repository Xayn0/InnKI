/** Data and markup from elsewhere must not break a document, run code or carry anything away. */
import { expect, test as unwatchedTest, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import { run, stubAgent } from './support/agentApi.ts';
import { expectInk, expectSavedElements, openEmptyDraft } from './support/app.ts';
import { drawWithPen, line } from './support/input.ts';
import { test } from './support/test.ts';

const STROKE = line({ x: 400, y: 400 }, { x: 550, y: 400 });
const ON_STROKE = { x: 470, y: 400 };

const BASE = { author: 'user', createdAt: 0, x: 0, y: 0, width: 150, height: 30 };
const TEXT = { ...BASE, id: 'text', type: 'text', text: 'Pasted', fontSize: 20, color: 'ink.blue' };
/** Rendering this one throws. */
const BROKEN = { ...TEXT, id: 'broken', text: 5 };

test('a broken element from the clipboard is left out', async ({ page }) => {
  await openEmptyDraft(page);
  await paste(page, [BROKEN]);
  await paste(page, [BROKEN, TEXT]);
  await expect(page.locator('[data-element-id]', { hasText: 'Pasted' })).toBeVisible();
  await expectSavedElements(page, 1);
});

test('a damaged document opens, and is not changed by looking at it', async ({ page }) => {
  const notice = page.getByText('One item in “Untitled” could not be read');
  await openEmptyDraft(page);
  await drawWithPen(page, STROKE);
  await expectSavedElements(page, 1);
  await damageStoredDocument(page, BROKEN);

  await page.reload();
  await expect(notice).toBeVisible();
  await expectInk(page, ON_STROKE);
  // The new position is saved when the page is left.
  await page.mouse.move(600, 500);
  await page.mouse.wheel(0, 60);
  await expectInk(page, ON_STROKE, false);
  await page.reload();
  await expect(notice).toBeVisible();
  await expectSavedElements(page, 2);

  await drawWithPen(page, line({ x: 400, y: 550 }, { x: 550, y: 550 }));
  await drawWithPen(page, line({ x: 400, y: 600 }, { x: 550, y: 600 }));
  await expectSavedElements(page, 3);
});

test('connecting OpenRouter works under the security policy', async ({ page }) => {
  await page.route('https://openrouter.ai/api/v1/auth/keys', (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      json: { key: 'sk-or-test' },
    }),
  );
  await page.goto('./');
  // As if the user had just been sent to OpenRouter.
  await page.evaluate(() => {
    const pending = { verifier: 'verifier', state: 'state', startedAt: Date.now() };
    sessionStorage.setItem('innki.openrouter.pending', JSON.stringify(pending));
  });
  await page.goto('./?code=code&state=state');
  await expect(page.getByText('OpenRouter is connected')).toBeVisible();
  expect(page.url()).not.toContain('code=');
});

unwatchedTest('the security policy stops foreign scripts and requests', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'document.title = "taken over"';
    const image = document.createElement('div');
    image.innerHTML = '<img src="missing.png" onerror="document.title = `taken over`">';
    document.body.append(script, image);
  });
  const reachesOutside = await page.evaluate(() =>
    fetch('https://example.com/', { mode: 'no-cors' }).then(
      () => true,
      () => false,
    ),
  );
  expect(reachesOutside).toBe(false);
  await expect(page).toHaveTitle('InnKI');
});

test('a crafted download with 400 nested quotes opens and reloads without crashing', async ({
  page,
}) => {
  const docId = 'crafted-quotes';
  const library = {
    format: 'innki',
    version: 1,
    folders: [],
    documents: [
      {
        id: docId,
        kind: 'draft',
        title: 'Crafted',
        folderId: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    files: [],
  };
  const content = {
    scene: {
      elements: {
        b1: {
          id: 'b1',
          type: 'block',
          author: 'ai',
          createdAt: 0,
          x: 100,
          y: 100,
          width: 400,
          height: 200,
          data: { kind: 'markdown', markdown: `${'> '.repeat(400)}deep` },
        },
      },
      order: ['b1'],
    },
    camera: null,
    thread: [],
  };
  const archive = Buffer.from(
    zipSync({
      'innki/library.json': strToU8(JSON.stringify(library)),
      [`innki/${docId}.json`]: strToU8(JSON.stringify(content)),
    }),
  );

  await openEmptyDraft(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Account' }).click();
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open a download…' }).click();
  await (
    await choosing
  ).setFiles({
    name: 'crafted.zip',
    mimeType: 'application/zip',
    buffer: archive,
  });
  await expect(page.getByText(/^1 document is in “Download opened on/)).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).first().click();
  await page.getByRole('button', { name: 'All notebooks' }).click();
  await page
    .getByRole('listitem')
    .getByRole('button', { name: /^Download opened on/ })
    .click();
  await page.getByRole('treeitem', { name: 'Crafted' }).click();
  await expect(page.getByText('deep')).toBeVisible();

  await page.reload();
  await expect(page.getByText('deep')).toBeVisible();
  await page.reload();
  await expect(page.getByText('deep')).toBeVisible();
});

test('an answer with constructor color leaves the app usable after reload', async ({ page }) => {
  await stubAgent(page, () => run('\\textcolor{constructor}{safe-word}'));
  await openEmptyDraft(page);
  await drawWithPen(page, STROKE);
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await page.getByRole('textbox', { name: 'Ask the assistant' }).fill('Test color');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('safe-word')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('application', { name: 'Canvas' })).toBeVisible();
});

test('18 quotes around a deeply nested hat formula do not crash the tab', async ({ page }) => {
  const payload = `${'> '.repeat(18)}$${'\\hat{'.repeat(20)}x${'}'.repeat(20)}$`;
  await stubAgent(page, () => run(payload));
  await openEmptyDraft(page);
  await drawWithPen(page, STROKE);
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await page.getByRole('textbox', { name: 'Ask the assistant' }).fill('Test nesting');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText(/\\hat\{/)).toBeVisible();
  await expect(page.getByRole('application', { name: 'Canvas' })).toBeVisible();
});

/** Pastes what another web page could have put on the clipboard. */
async function paste(page: Page, elements: unknown[]): Promise<void> {
  await page.evaluate((json) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('application/x-innki-elements+json', json);
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
  }, JSON.stringify(elements));
}

/** Adds an element to the only stored document, past all checks of the app. */
async function damageStoredDocument(page: Page, element: { id: string }): Promise<void> {
  await page.evaluate(async (broken) => {
    const settle = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const database = await settle(indexedDB.open('innki'));
    const store = database.transaction('contents', 'readwrite').objectStore('contents');
    const [stored] = await settle(store.getAll());
    stored.content.scene.elements[broken.id] = broken;
    stored.content.scene.order.push(broken.id);
    await settle(store.put(stored));
    database.close();
  }, element);
}
