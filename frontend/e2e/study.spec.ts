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

    store.put({
      ...base,
      id: 'missed-only',
      notebookId: 'cs',
      title: 'Algorithms',
      startsAt: day(-6, 19),
      studiedSeconds: 0,
    });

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
  await expect(page.getByRole('radiogroup', { name: 'Dashboard' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Book a study session' }).click();

  const dialog = page.getByRole('dialog', { name: 'Book a study session' });
  await expect(dialog.getByLabel('Notebook')).toHaveValue('new');
  await dialog.getByLabel('What do you want to study?').fill('Linear algebra');
  const tomorrow = dateInput(1);
  await dialog.getByLabel('Day').fill(tomorrow);
  await dialog.getByLabel('Start').fill('10:00');
  await dialog.getByLabel('How long').selectOption('60');

  await dialog.getByText('On and off', { exact: true }).click();
  const sourceLink = dialog.locator('a[target="_blank"]').first();
  await expect(sourceLink).toHaveAttribute('href', /^https:\/\//);

  await dialog.getByRole('textbox', { name: 'Goal 1' }).fill('Solve sheet 1');
  await dialog.getByRole('button', { name: 'Add a goal' }).click();
  await dialog.getByRole('textbox', { name: 'Goal 2' }).fill('Check proofs');
  await dialog.getByRole('button', { name: 'Book it' }).click();

  await expect(page.getByText('Booked. Now you only have to show up.')).toBeVisible();
  await expect(
    page.getByRole('listitem').getByRole('button', { name: /^Linear algebra/ }),
  ).toBeVisible();
  const schedule = page.getByRole('region', { name: 'Study schedule' });
  await expect(schedule.getByRole('button', { name: /Linear algebra/ }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Book a study session' }).click();
  await dialog.getByLabel('What do you want to study?').fill('Physics');
  await dialog.getByLabel('Day').fill(tomorrow);
  await dialog.getByLabel('Start').fill('10:30');
  await dialog.getByLabel('How long').selectOption('60');
  await dialog.getByRole('button', { name: 'Book it' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await page.keyboard.press('Escape');

  await schedule.getByRole('radio', { name: 'Calendar' }).click();
  await expect(schedule.locator('[data-duration-minutes="60"]')).toBeVisible();

  await schedule.getByRole('radio', { name: 'All booked' }).click();
  await expect(schedule.getByRole('heading', { name: 'Upcoming (1)' })).toBeVisible();

  await schedule.getByRole('button', { name: 'Edit' }).click();
  const editDialog = page.getByRole('dialog', { name: 'Change your session' });
  await editDialog.getByLabel('What do you want to study?').fill('Matrices');
  await editDialog.getByRole('button', { name: 'Save' }).click();

  await expect(schedule.getByRole('button', { name: /Matrices/ })).toBeVisible();
  await schedule.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('Cancelled “Matrices”')).toBeVisible();
  await expect(schedule.getByText('No upcoming study sessions booked yet.')).toBeVisible();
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

  await timerDialog.getByRole('button', { name: 'Break' }).click();
  await expect(page.getByRole('button', { name: 'Study timer, break' })).toBeVisible();
  await expect(timerDialog.getByText(/Mid-session break/)).toBeVisible();
  await timerDialog.getByRole('button', { name: 'End break' }).click();

  await expect(page.getByRole('button', { name: 'Study timer, paused' })).toBeVisible();
  await timerDialog.getByRole('button', { name: 'Finish session' }).click();
  await expect(page.getByRole('button', { name: 'Study timer', exact: true })).toBeVisible();
});

test('reviews finished goals with a quote and displays Statistics with breaks tracker', async ({
  page,
}) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'A fresh week' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Daily focus & breaks' })).toHaveCount(0);
  await seedStudyHistory(page);
  await page.reload();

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

  await page.reload();
  await expect(page.getByText('How did it go?')).toHaveCount(0);

  await page.getByRole('button', { name: 'Expand statistics' }).click();
  await expect(page.getByRole('heading', { name: 'Daily focus & breaks' })).toBeVisible();
  const activity = page.getByRole('region', { name: 'Daily focus & breaks' });
  const dayBars = activity.getByRole('button');
  await expect(dayBars).toHaveCount(30);
  for (const label of await dayBars.allInnerTexts()) {
    expect(label.trim()).not.toMatch(/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)$/);
  }
  await dayBars.nth(28).hover();
  const popover = activity.getByRole('tooltip');
  await expect(popover).toBeVisible();
  await expect(popover).toContainText(/Focus/);
  await expect(popover).toContainText(/session/i);
  await expect(popover).toContainText(/Breaks/);
  await expect(page.getByRole('heading', { name: 'Breaks tracker' })).toBeVisible();
  await expect(page.getByText('On target', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Did you show up?' })).toBeVisible();
  await expect(page.locator(`[data-day="${dateInput(-1)}"] [data-status="done"]`)).toBeVisible();
  await expect(page.locator(`[data-day="${dateInput(-6)}"] [data-status="missed"]`)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Where your time went' })).toBeVisible();
  await expect(page.getByText('Linear algebra', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'When you show up' })).toBeVisible();
  await expect(page.getByText(/in the morning.*in the evening/i)).toBeVisible();

  await page.getByRole('button', { name: 'Show less' }).click();
  await expect(page.getByRole('heading', { name: 'Daily focus & breaks' })).toHaveCount(0);
});
