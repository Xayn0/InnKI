import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { API_URL } from './support/agentApi.ts';
import { test } from './support/test.ts';

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
};

const REPORT_ONE = {
  resolvedModel: {
    id: 'free-gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    isFree: true,
    service: 'Google',
  },
  report: {
    title: 'Strong 3 PM Linear algebra, fragile Algorithms',
    dataSufficiency: 'sufficient',
    dataNotice: null,
    profileOverview:
      'You consistently kept 3 PM Linear algebra sessions and struggled with evening Algorithms blocks. Afternoon Pomodoros fit your pacing best.',
    comparisonToPrevious: null,
    highlights: [
      {
        category: 'strength',
        title: 'Reliable 3 PM Linear algebra',
        evidence: '4 of 4 booked blocks kept (200 min).',
        detail: 'Early afternoon focus produced clean completions and met your goals.',
        action: 'Keep booking proof work at 15:00.',
      },
      {
        category: 'warning',
        title: 'Evening Algorithms attrition',
        evidence: '0 of 3 booked blocks kept.',
        detail: 'Late bookings after 19:00 repeatedly went unstarted.',
        action: 'Move one short Algorithms block before dinner.',
      },
    ],
    charts: [
      {
        kind: 'bar',
        title: 'Focus by subject',
        unit: 'min',
        items: [
          { label: 'Linear algebra', value: 200, tone: 'studied' },
          { label: 'Algorithms', value: 0, tone: 'danger' },
        ],
      },
      {
        kind: 'stacked_bar',
        title: 'Booked outcomes',
        series: ['Kept', 'Missed'],
        items: [
          { label: 'Linear algebra', primary: 4, secondary: 0 },
          { label: 'Algorithms', primary: 0, secondary: 3 },
        ],
      },
      {
        kind: 'trend',
        title: 'Daily focus rhythm',
        unit: 'min',
        points: [
          { label: 'Mon', value: 50 },
          { label: 'Tue', value: 50 },
          { label: 'Wed', value: 50 },
          { label: 'Thu', value: 50 },
        ],
      },
      {
        kind: 'columns',
        title: 'Plan comparison',
        headers: ['Plan', 'Sessions', 'Kept'],
        rows: [['Pomodoro', '7', '57%']],
      },
    ],
    closingQuote: {
      leadIn: 'But remember...',
      quote: 'Success is the sum of small efforts, repeated day in and day out.',
      author: 'Robert Collier',
    },
  },
};

const REPORT_TWO = {
  resolvedModel: {
    id: 'free-gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    isFree: true,
    service: 'Google',
  },
  report: {
    ...REPORT_ONE.report,
    title: 'Follow-up baseline review',
    comparisonToPrevious: {
      summary: 'Your second review keeps the same strong 3 PM Linear algebra anchor.',
      improved: ['Baseline comparison is now tracked.'],
      worsening: [],
      steady: ['3 PM Linear algebra remains steady.'],
    },
  },
};

const EMPTY_REPORT = {
  resolvedModel: {
    id: 'auto',
    label: 'Auto',
    isFree: true,
  },
  report: {
    title: 'Starting from a blank study slate',
    dataSufficiency: 'insufficient',
    dataNotice: 'No study sessions were recorded in this range, so trends cannot be judged yet.',
    profileOverview: 'There are no logged sessions yet to analyze.',
    comparisonToPrevious: null,
    highlights: [
      {
        category: 'experiment',
        title: 'Log your first block',
        evidence: '0 sessions in range.',
        detail: 'One 25-minute session gives you a starting point.',
        action: 'Book and complete a single Pomodoro today.',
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

async function seedStudyData(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const settle = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const HOUR = 3600_000;
    const now = Date.now();
    const iso = (ms: number) => new Date(ms).toISOString();
    const day = (offset: number, hour: number) => {
      const date = new Date();
      date.setDate(date.getDate() + offset);
      date.setHours(hour, 0, 0, 0);
      return date.toISOString();
    };

    const appDb = await settle(indexedDB.open('innki'));
    const appTx = appDb.transaction('folders', 'readwrite');
    appTx.objectStore('folders').put({
      id: 'la',
      name: 'Linear algebra',
      parentId: null,
      createdAt: iso(now - 20 * 24 * HOUR),
      updatedAt: iso(now - HOUR),
    });
    appTx.objectStore('folders').put({
      id: 'cs',
      name: 'Algorithms',
      parentId: null,
      createdAt: iso(now - 20 * 24 * HOUR),
      updatedAt: iso(now - 2 * HOUR),
    });
    await new Promise((resolve) => (appTx.oncomplete = resolve));
    appDb.close();

    const studyDb = await settle(indexedDB.open('innki-study'));
    const store = studyDb.transaction('sessions', 'readwrite').objectStore('sessions');
    for (let i = 1; i <= 4; i += 1) {
      store.put({
        id: `la-${i}`,
        notebookId: 'la',
        title: 'Linear algebra',
        plan: 'pomodoro',
        plannedMinutes: 50,
        goals: [{ text: `Sheet ${i}`, isReached: true, note: 'Sharp focus at 3 PM.' }],
        startsAt: day(-i, 15),
        studiedSeconds: 3000,
        reviewedAt: day(-i, 16),
      });
    }
    for (let i = 1; i <= 3; i += 1) {
      store.put({
        id: `cs-${i}`,
        notebookId: 'cs',
        title: 'Algorithms',
        plan: 'pomodoro',
        plannedMinutes: 50,
        goals: [{ text: `Trees ${i}`, isReached: false, note: 'Too tired late.' }],
        startsAt: day(-i, 19),
        studiedSeconds: 0,
        reviewedAt: day(-i, 20),
      });
    }
    await new Promise((resolve) => (store.transaction.oncomplete = resolve));

    if (studyDb.objectStoreNames.contains('breaks')) {
      const breakStore = studyDb.transaction('breaks', 'readwrite').objectStore('breaks');
      breakStore.put({
        id: 'brk-1',
        sessionId: 'la-1',
        notebookId: 'la',
        kind: 'planned',
        startsAt: day(-1, 16),
        targetSeconds: 300,
        durationSeconds: 280,
      });
      await new Promise((resolve) => (breakStore.transaction.oncomplete = resolve));
    }
    studyDb.close();
  });
}

async function stubModels(page: Page): Promise<void> {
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
}

test('generates a study review in the background, opens it from a canvas toast, exports HTML, chats persistently, and compares across reports', async ({
  page,
}) => {
  await stubModels(page);

  const reviewRequests: Array<{ previousReports: Array<{ id: string; title: string }> }> = [];
  const chatRequests: Array<{ message: string; history: Array<{ role: string; text: string }> }> =
    [];
  let releaseFirstReport!: () => void;
  const firstReportGate = new Promise<void>((resolve) => {
    releaseFirstReport = resolve;
  });

  await page.route(`${API_URL}/api/study/review`, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    const body = route.request().postDataJSON() as {
      previousReports: Array<{ id: string; title: string }>;
    };
    reviewRequests.push(body);
    if (reviewRequests.length === 1) {
      await firstReportGate;
      await route.fulfill({ headers: CORS_HEADERS, json: REPORT_ONE });
      return;
    }
    await route.fulfill({ headers: CORS_HEADERS, json: REPORT_TWO });
  });

  await page.route(`${API_URL}/api/study/chat`, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    const body = route.request().postDataJSON() as {
      message: string;
      history: Array<{ role: string; text: string }>;
    };
    chatRequests.push(body);
    const events = [
      {
        type: 'run.started',
        model: REPORT_ONE.resolvedModel,
      },
      {
        type: 'message.delta',
        text: 'Try moving one short Algorithms Pomodoro to 15:00 before dinner.',
      },
      {
        type: 'run.completed',
        text: 'Try moving one short Algorithms Pomodoro to 15:00 before dinner.',
      },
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
  await expect(page.getByRole('button', { name: 'Performance review' })).toBeVisible();
  await seedStudyData(page);
  await page.reload();

  await page.getByRole('button', { name: 'Performance review' }).click();
  const dialog = page.getByRole('dialog', { name: 'Performance review' });
  await expect(dialog.getByRole('button', { name: 'All sessions' })).toBeVisible();
  await expect(dialog.getByText(/7 sessions/)).toBeVisible();

  await dialog.getByRole('button', { name: 'Last 7d' }).click();
  await dialog.getByRole('button', { name: 'All sessions' }).click();
  await dialog.getByRole('button', { name: 'Generate report' }).click();

  await expect(
    dialog.getByText(/You can close this dialog and keep working in InnKI/),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'New notebook' }).click();
  await page.getByRole('textbox', { name: 'Name of the notebook' }).fill('Focus notes');
  await page.keyboard.press('Enter');
  await page.getByRole('main').getByRole('button', { name: 'New draft' }).last().click();
  await expect(page.getByRole('tab', { name: 'Untitled', exact: true })).toBeVisible();

  releaseFirstReport();
  await expect(page.getByText('Performance review ready')).toBeVisible();
  await page.getByRole('button', { name: 'Open report' }).click();

  await expect(
    dialog.getByRole('heading', { name: 'Strong 3 PM Linear algebra, fragile Algorithms' }),
  ).toBeVisible();
  await expect(
    dialog.getByText(/You consistently kept 3 PM Linear algebra sessions/),
  ).toBeVisible();
  await expect(dialog.getByText('Focus by subject')).toBeVisible();
  await expect(dialog.getByText('Booked outcomes')).toBeVisible();
  await expect(dialog.getByText('Daily focus rhythm')).toBeVisible();
  await expect(dialog.getByText('Plan comparison')).toBeVisible();
  await expect(dialog.getByText('But remember...')).toBeVisible();
  await expect(dialog.getByText(/Robert Collier/)).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download HTML' }).click();
  const download = await downloadPromise;
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  const exported = await readFile(downloadPath!, 'utf-8');
  expect(exported).toContain('Strong 3 PM Linear algebra, fragile Algorithms');
  expect(exported).toContain('<svg');
  expect(exported.toLowerCase()).not.toContain('<script');

  await dialog.getByRole('button', { name: 'Talk about your results' }).first().click();
  const input = dialog.getByRole('textbox', { name: 'Ask about your performance review' });
  await input.fill('Why do I miss Algorithms?');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(
    dialog.getByText('Try moving one short Algorithms Pomodoro to 15:00 before dinner.'),
  ).toBeVisible();

  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'All notebooks' }).click();
  await page.getByRole('button', { name: /Performance review/ }).click();
  await dialog.getByRole('button', { name: 'Talk about your results' }).first().click();
  await expect(dialog.getByText('Why do I miss Algorithms?')).toBeVisible();
  await expect(
    dialog.getByText('Try moving one short Algorithms Pomodoro to 15:00 before dinner.'),
  ).toBeVisible();

  await dialog.getByRole('button', { name: 'New review' }).click();
  await dialog.getByRole('button', { name: 'Generate report' }).click();
  await expect(dialog.getByRole('heading', { name: 'Follow-up baseline review' })).toBeVisible();
  await expect(dialog.getByText('Since last report')).toBeVisible();
  expect(reviewRequests).toHaveLength(2);
  expect(reviewRequests[1]!.previousReports).toHaveLength(1);
  expect(reviewRequests[1]!.previousReports[0]!.title).toBe(
    'Strong 3 PM Linear algebra, fragile Algorithms',
  );

  const history = dialog.getByRole('combobox', { name: 'Saved performance reviews' });
  const reportOneOption = await history
    .locator('option', { hasText: 'Strong 3 PM Linear algebra, fragile Algorithms' })
    .getAttribute('value');
  expect(reportOneOption).not.toBeNull();
  await history.selectOption(reportOneOption!);
  await dialog.getByRole('button', { name: 'Talk about your results' }).first().click();
  await expect(dialog.getByText('Why do I miss Algorithms?')).toBeVisible();
  await expect(
    dialog.getByText('Try moving one short Algorithms Pomodoro to 15:00 before dinner.'),
  ).toBeVisible();
  expect(chatRequests).toHaveLength(1);
});

test('handles zero sessions honestly without blocking generation', async ({ page }) => {
  await stubModels(page);
  await page.route(`${API_URL}/api/study/review`, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    await route.fulfill({ headers: CORS_HEADERS, json: EMPTY_REPORT });
  });

  await page.goto('./');
  await page.getByRole('button', { name: 'Performance review' }).click();
  const dialog = page.getByRole('dialog', { name: 'Performance review' });
  await expect(dialog.getByText(/0 sessions/)).toBeVisible();
  const generate = dialog.getByRole('button', { name: 'Generate report' });
  await expect(generate).toBeEnabled();
  await generate.click();

  await expect(
    dialog.getByRole('heading', { name: 'Starting from a blank study slate' }),
  ).toBeVisible();
  await expect(dialog.getByText(/No study sessions were recorded in this range/)).toBeVisible();
});
