/** Study booking, plan sources, timer + break controls, goal review, quotes, tracker, and Statistics. */
import { expect, type Page } from '@playwright/test';
import { openEmptyDraft } from './support/app.ts';
import { test } from './support/test.ts';

function dateInput(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

async function seedStudyHistory(page: Page): Promise<void> {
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
      createdAt: iso(now - 30 * 24 * HOUR),
      updatedAt: iso(now - HOUR),
    });
    appTx.objectStore('folders').put({
      id: 'cs',
      name: 'Algorithms',
      parentId: null,
      createdAt: iso(now - 30 * 24 * HOUR),
      updatedAt: iso(now - 2 * HOUR),
    });
    await new Promise((resolve) => (appTx.oncomplete = resolve));
    appDb.close();

    const studyDb = await settle(indexedDB.open('innki-study'));
    const store = studyDb.transaction('sessions', 'readwrite').objectStore('sessions');
    const base = {
      notebookId: 'la',
      title: 'Linear algebra',
      plan: 'pomodoro',
      plannedMinutes: 60,
      goals: [],
      studiedSeconds: 0,
      reviewedAt: null,
    };
    // Morning sessions kept (green), evening sessions missed (red dot) for a clear pattern.
    for (let i = 1; i <= 5; i += 1) {
      store.put({
        ...base,
        id: `m-${i}`,
        startsAt: day(-i, 9),
        studiedSeconds: 3000,
      });
      store.put({
        ...base,
        id: `e-${i}`,
        notebookId: 'cs',
        title: 'Algorithms',
        startsAt: day(-i, 19),
        studiedSeconds: 0,
      });
    }
    // One missed-only day so the tracker renders a red dot too.
    store.put({
      ...base,
      id: 'missed-only',
      notebookId: 'cs',
      title: 'Algorithms',
      startsAt: day(-6, 19),
      studiedSeconds: 0,
    });
    // Just-finished session with two goals waiting for review.
    store.put({
      ...base,
      id: 'review-me',
      title: 'Eigenvalues',
      startsAt: iso(now - 2 * HOUR),
      plannedMinutes: 60,
      studiedSeconds: 2400,
      goals: [
        { text: 'Finish sheet 3', isReached: null, note: '' },
        { text: 'Review proof notes', isReached: null, note: '' },
      ],
    });
    await new Promise((resolve) => (store.transaction.oncomplete = resolve));

    if (studyDb.objectStoreNames.contains('breaks')) {
      const breakStore = studyDb.transaction('breaks', 'readwrite').objectStore('breaks');
      breakStore.put({
        id: 'b-1',
        sessionId: 'm-1',
        notebookId: 'la',
        kind: 'planned',
        startsAt: day(-1, 10),
        targetSeconds: 300,
        durationSeconds: 290,
      });
      await new Promise((resolve) => (breakStore.transaction.oncomplete = resolve));
    }
    studyDb.close();
  });
}

test('books a session with a new notebook by default, blocks overlaps, edits, and cancels it', async ({
  page,
}) => {
  await page.goto('./');
  await page.getByRole('radio', { name: 'Statistics' }).click();
  await page.getByRole('button', { name: 'Book a study session' }).click();

  const dialog = page.getByRole('dialog', { name: 'Book a study session' });
  await expect(dialog.getByLabel('Notebook')).toHaveValue('new');
  await dialog.getByLabel('What do you want to study?').fill('Linear algebra');
  const tomorrow = dateInput(1);
  await dialog.getByLabel('Day').fill(tomorrow);
  await dialog.getByLabel('Start').fill('10:00');
  await dialog.getByLabel('How long').selectOption('60');

  // Plan picker shows honest descriptions and external research links.
  await dialog.getByText('On and off', { exact: true }).click();
  const sourceLink = dialog.locator('a[target="_blank"]').first();
  await expect(sourceLink).toHaveAttribute('href', /^https:\/\//);

  await dialog.getByRole('textbox', { name: 'Goal 1' }).fill('Solve sheet 1');
  await dialog.getByRole('button', { name: 'Add a goal' }).click();
  await dialog.getByRole('textbox', { name: 'Goal 2' }).fill('Check proofs');
  await dialog.getByRole('button', { name: 'Book it' }).click();

  await expect(page.getByText('Booked. Now you only have to show up.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Linear algebra/ })).toBeVisible();

  // Overlapping session is blocked with an inline alert.
  await page.getByRole('button', { name: 'Book a study session' }).click();
  await dialog.getByLabel('What do you want to study?').fill('Physics');
  await dialog.getByLabel('Day').fill(tomorrow);
  await dialog.getByLabel('Start').fill('10:30');
  await dialog.getByLabel('How long').selectOption('60');
  await dialog.getByRole('button', { name: 'Book it' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await page.keyboard.press('Escape');

  // New notebook was created automatically.
  await page.getByRole('radio', { name: 'Notebooks' }).click();
  await expect(
    page.getByRole('listitem').getByRole('button', { name: /^Linear algebra/ }),
  ).toBeVisible();

  // Edit and then cancel the booked session.
  await page.getByRole('radio', { name: 'Statistics' }).click();
  await page
    .getByRole('button', { name: /Linear algebra/ })
    .first()
    .click();
  const sessionDialog = page.getByRole('dialog', { name: 'Linear algebra' });
  await sessionDialog.getByRole('button', { name: 'Change' }).click();
  const editDialog = page.getByRole('dialog', { name: 'Change your session' });
  await editDialog.getByLabel('What do you want to study?').fill('Matrices');
  await editDialog.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByRole('button', { name: /Matrices/ })).toBeVisible();
  await page
    .getByRole('button', { name: /Matrices/ })
    .first()
    .click();
  await page
    .getByRole('dialog', { name: 'Matrices' })
    .getByRole('button', { name: 'Cancel session' })
    .click();
  await expect(page.getByRole('button', { name: /Matrices/ })).toHaveCount(0);
});

test('runs, pauses for a break, resumes, and finishes the study timer inside a notebook', async ({
  page,
}) => {
  await openEmptyDraft(page);
  await page.getByRole('button', { name: 'Study timer' }).click();
  const popover = page.getByRole('dialog', { name: 'Study timer' });
  await popover.getByText('Freestyle', { exact: true }).click();
  await popover.getByRole('button', { name: 'Start' }).click();

  const running = page.getByRole('button', { name: 'Study timer, focus' });
  await expect(running).toBeVisible();
  await running.click();
  const timerDialog = page.getByRole('dialog', { name: 'Study timer' });
  await expect(timerDialog.getByRole('timer')).toBeVisible();
  await timerDialog.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Study timer, paused' })).toBeVisible();
  await timerDialog.getByRole('button', { name: 'Go on' }).click();
  await expect(page.getByRole('button', { name: 'Study timer, focus' })).toBeVisible();

  // Mid-session break pauses studying and counts upward.
  await timerDialog.getByRole('button', { name: 'Break' }).click();
  await expect(page.getByRole('button', { name: 'Study timer, break' })).toBeVisible();
  await expect(timerDialog.getByText(/Mid-session break/)).toBeVisible();
  await timerDialog.getByRole('button', { name: 'End break' }).click();
  // Ending a break never auto-starts studying.
  await expect(page.getByRole('button', { name: 'Study timer, paused' })).toBeVisible();
  await timerDialog.getByRole('button', { name: 'Finish session' }).click();
  await expect(page.getByRole('button', { name: 'Study timer', exact: true })).toBeVisible();
});

test('reviews finished goals with a quote and displays Statistics with breaks tracker', async ({
  page,
}) => {
  await page.goto('./');
  await page.getByRole('radio', { name: 'Statistics' }).click();
  await expect(page.getByRole('heading', { name: 'A fresh week' })).toBeVisible();
  await seedStudyHistory(page);
  await page.reload();

  // Review prompt waits on the Notebooks tab of the dashboard.
  await page.getByRole('radio', { name: 'Notebooks' }).click();
  await expect(page.getByText('How did it go?')).toBeVisible();
  await page.getByRole('button', { name: 'Look back' }).click();

  const review = page.getByRole('dialog', { name: 'Eigenvalues' });
  await expect(review.getByText('Goal 1 of 2')).toBeVisible();
  await review.getByRole('radio', { name: 'Did it' }).click();
  await review.getByRole('textbox', { name: 'Your note' }).fill('Worked through examples.');
  await review.getByRole('button', { name: 'Next' }).click();

  await expect(review.getByText('Goal 2 of 2')).toBeVisible();
  await review.getByRole('radio', { name: 'Not this time' }).click();
  await review.getByRole('button', { name: 'Finish' }).click();

  const quoteDialog = page.getByRole('dialog', { name: '1 of 2 goals reached' });
  await expect(quoteDialog.locator('blockquote')).not.toBeEmpty();
  await quoteDialog.getByRole('button', { name: 'Done' }).click();

  // Review state persists across reload.
  await page.reload();
  await expect(page.getByText('How did it go?')).toHaveCount(0);

  // Statistics dashboard renders KPIs, activity chart, breaks tracker, daily heatmap, notebooks, and pattern.
  await page.getByRole('radio', { name: 'Statistics' }).click();
  await expect(page.getByRole('heading', { name: 'Daily focus & breaks' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Breaks tracker' })).toBeVisible();
  await expect(page.getByText('On target', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Did you show up?' })).toBeVisible();
  await expect(page.locator(`[data-day="${dateInput(-1)}"] [data-status="done"]`)).toBeVisible();
  await expect(page.locator(`[data-day="${dateInput(-6)}"] [data-status="missed"]`)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Where your time went' })).toBeVisible();
  await expect(page.getByText('Linear algebra', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'When you show up' })).toBeVisible();
  await expect(page.getByText(/in the morning.*in the evening/i)).toBeVisible();
});
