import { expect, type Page } from '@playwright/test';
import { API_URL, run, stubAgent } from './support/agentApi.ts';
import { openEmptyDraft, tool } from './support/app.ts';
import { circle, drawWithPen } from './support/input.ts';
import { test } from './support/test.ts';

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
};

const REPORT_PAYLOAD = {
  resolvedModel: {
    id: 'free-gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    isFree: true,
    service: 'Google',
  },
  report: {
    title: 'Focused afternoon study cadence',
    dataSufficiency: 'limited',
    dataNotice: 'Only a few sessions are logged.',
    profileOverview: 'Afternoon sessions held steady while evening sessions slipped.',
    comparisonToPrevious: null,
    highlights: [
      {
        category: 'strength',
        title: 'Strong afternoon rhythm',
        evidence: '3 of 3 sessions kept.',
        detail: 'Consistent energy between 14:00 and 17:00.',
        action: 'Keep booking tough work in the afternoon.',
      },
    ],
    charts: [],
    closingQuote: {
      leadIn: 'But remember...',
      quote: 'Well begun is half done.',
      author: 'Aristotle',
    },
  },
};

interface StoredElement {
  type: string;
  author?: string;
  color?: string;
  opacity?: number;
}

function isExpectedStubNoise(message: string): boolean {
  return (
    message.includes('ERR_NAME_NOT_RESOLVED') ||
    message.includes('Could not resolve hostname') ||
    message.includes('Error resolving') ||
    message.includes('Name or service not known') ||
    message.includes('interactive-widget')
  );
}

async function readSceneElements(page: Page): Promise<StoredElement[]> {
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
      content: { scene: { elements: Record<string, StoredElement>; order: string[] } };
    }>;
    database.close();
    return contents.flatMap(({ content }) =>
      content.scene.order.flatMap((id) => {
        const element = content.scene.elements[id];
        return element ? [element] : [];
      }),
    );
  });
}

async function ask(page: Page, question: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Ask the assistant' }).fill(question);
  await page.getByRole('button', { name: 'Send' }).click();
}

test('renders 1:1 overlay sketches and colored annotations, accepts, and undoes cleanly', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && !isExpectedStubNoise(message.text())) {
      consoleErrors.push(message.text());
    }
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await stubAgent(page, ({ canvas }) =>
    run(
      'Marked the diagram.',
      {
        id: 'overlay-1',
        kind: 'sketch',
        style: 'handwriting',
        placement: 'overlay',
        anchor: {},
        sketch: {
          width: 1200,
          height: 800,
          coordinateSpace: 'image',
          image: 0,
          items: [
            {
              kind: 'line',
              x1: 120,
              y1: 120,
              x2: 360,
              y2: 320,
              color: 'red',
              dashed: true,
              strokeWidth: 4,
              opacity: 0.75,
            },
            {
              kind: 'arc',
              cx: 200,
              cy: 200,
              r: 40,
              startDeg: 0,
              endDeg: 90,
              color: 'blue',
              strokeWidth: 3,
              opacity: 0.85,
            },
          ],
        },
      },
      {
        id: 'ann-1',
        kind: 'annotate',
        target: { regionId: canvas.regions[0]?.id },
        style: 'circle',
        color: 'red',
        note: 'Check angle',
      },
    ),
  );

  await openEmptyDraft(page);
  await drawWithPen(page, circle({ x: 420, y: 300 }, 60));

  await page.getByRole('button', { name: 'Show assistant' }).click();
  await ask(page, 'Draw overlay and mark red circle');
  await expect(page.getByText('Marked the diagram.')).toBeVisible();

  await page.getByRole('button', { name: 'Accept all' }).click();
  await expect(page.getByRole('button', { name: 'Accept all' })).toHaveCount(0);

  await expect
    .poll(async () => {
      const elements = await readSceneElements(page);
      const hasTranslucentStroke = elements.some(
        (el) => el.type === 'stroke' && el.author === 'ai' && (el.opacity ?? 1) < 1,
      );
      const hasRedAnnotation = elements.some(
        (el) => el.type === 'annotation' && el.color === 'ink.red',
      );
      return hasTranslucentStroke && hasRedAnnotation;
    })
    .toBe(true);

  await tool(page, 'Undo').click();
  await expect
    .poll(async () => {
      const elements = await readSceneElements(page);
      return elements.some((el) => el.author === 'ai');
    })
    .toBe(false);

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test('renders multi-color spans and wrapped 4-column table headers cleanly', async ({ page }) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && !isExpectedStubNoise(message.text())) {
      consoleErrors.push(message.text());
    }
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await stubAgent(page, ({ canvas }) =>
    run(
      'Updated notes and table.',
      {
        id: 'color-notes',
        kind: 'replace',
        style: 'handwriting',
        regionIds: [canvas.regions[0]?.id ?? 'ink-1'],
        markdown:
          '\\textcolor{red}{Def: $Av = \\lambda v$}  \n\\textcolor{blue}{Solve $\\det(A - \\lambda I) = 0$}',
      },
      {
        id: 'table-4col',
        kind: 'write',
        style: 'handwriting',
        anchor: {},
        placement: 'below',
        width: 'medium',
        markdown:
          '| Feature | BFS | DFS | Time Complexity |\n|---|---|---|---|\n| Order | Level | Depth | $O(V + E)$ |\n| Memory | Queue | Stack | $O(V)$ |',
      },
    ),
  );

  await openEmptyDraft(page);
  await drawWithPen(page, circle({ x: 420, y: 260 }, 50));

  await page.getByRole('button', { name: 'Show assistant' }).click();
  await ask(page, 'Rewrite notes in color and add a 4-column table');
  await expect(page.getByText('Updated notes and table.')).toBeVisible();

  await page.getByRole('button', { name: 'Accept all' }).click();
  await expect(page.getByRole('button', { name: 'Accept all' })).toHaveCount(0);

  await expect
    .poll(async () => {
      const elements = await readSceneElements(page);
      const colors = new Set(
        elements.filter((el) => el.type === 'stroke' && el.author === 'ai').map((el) => el.color),
      );
      return colors.has('ink.red') && colors.has('ink.blue');
    })
    .toBe(true);

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test('suppresses toast when review dialog is open, enforces 6000-char limit, and retries chat without duplicate bubbles', async ({
  page,
}) => {
  await page.route(`${API_URL}/api/models`, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    await route.fulfill({
      headers: CORS_HEADERS,
      json: {
        models: [
          {
            id: 'free-gemini-3.5-flash-lite',
            label: 'Gemini 3.5 Flash-Lite',
            tier: 'fast',
            isFree: true,
            service: 'Google',
            available: true,
          },
        ],
      },
    });
  });

  await page.route(`${API_URL}/api/study/review`, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    await route.fulfill({ headers: CORS_HEADERS, json: REPORT_PAYLOAD });
  });

  let chatAttempts = 0;
  await page.route(`${API_URL}/api/study/chat`, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    chatAttempts += 1;
    if (chatAttempts === 1) {
      await route.fulfill({
        status: 429,
        headers: CORS_HEADERS,
        json: { detail: 'Too many requests. Try again shortly.' },
      });
      return;
    }
    const events = [
      { type: 'run.started', model: REPORT_PAYLOAD.resolvedModel },
      { type: 'message.delta', text: 'Move Algorithms to 15:00 this week.' },
      { type: 'run.completed', text: 'Move Algorithms to 15:00 this week.' },
    ];
    await route.fulfill({
      headers: CORS_HEADERS,
      contentType: 'text/event-stream',
      body: events
        .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
        .join(''),
    });
  });

  await page.goto('./');
  await page.getByRole('button', { name: 'Performance review' }).click();
  const dialog = page.getByRole('dialog', { name: 'Performance review' });
  await dialog.getByRole('button', { name: 'Generate report' }).click();

  await expect(
    dialog.getByRole('heading', { name: 'Focused afternoon study cadence' }),
  ).toBeVisible();
  await expect(page.getByText('Performance review ready')).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Talk about your results' }).first().click();
  const input = dialog.getByRole('textbox', { name: 'Ask about your performance review' });
  await expect(input).toHaveAttribute('maxlength', '6000');

  await input.fill('a'.repeat(6200));
  expect((await input.inputValue()).length).toBe(6000);

  await input.fill('Why do I miss Algorithms?');
  await dialog.getByRole('button', { name: 'Send' }).click();

  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByText('Why do I miss Algorithms?')).toHaveCount(1);
  await expect(dialog.getByText('You · Not sent')).toBeVisible();

  await dialog.getByRole('button', { name: 'Retry' }).click();
  await expect(dialog.getByText('Move Algorithms to 15:00 this week.')).toBeVisible();
  await expect(dialog.getByText('Why do I miss Algorithms?')).toHaveCount(1);
  await expect(dialog.getByText('You · Not sent')).toHaveCount(0);
  expect(chatAttempts).toBe(2);
});
