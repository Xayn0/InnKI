/** Accounts from the first sign-in to their deletion, with a stubbed Supabase. */
import { expect, type Page } from '@playwright/test';
import { stubAccountApi } from './support/accountApi.ts';
import { API_URL, stubAgent } from './support/agentApi.ts';
import {
  block,
  createDraft,
  createNotebook,
  expectInk,
  expectSavedElements,
  NOTEBOOK,
  openEmptyDraft,
  openNotebook,
  tab,
  tool,
} from './support/app.ts';
import { drawWithPen, line } from './support/input.ts';
import { FakeSupabase, PICTURE_URL, SUPABASE_URL } from './support/supabase.ts';
import { test } from './support/test.ts';

const EMAIL = 'ada@example.com';
const PASSWORD = 'correct horse';
const STROKE = line({ x: 400, y: 400 }, { x: 550, y: 400 });
const ON_STROKE = { x: 470, y: 400 };

/** The part of a stored document that the tests look at. */
interface StoredContent {
  scene: { elements: object; order: string[] };
}

const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });

async function openSignIn(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Sign in( to sync)?$/ }).click();
  await expect(dialog(page, 'Sign in')).toBeVisible();
}

async function enter(page: Page, password: string, email = EMAIL): Promise<void> {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.keyboard.press('Enter');
}

async function expectSignedIn(page: Page, email = EMAIL): Promise<void> {
  await expect(page.getByRole('button', { name: email })).toBeVisible();
  // Nothing that could sign someone in stays in the address or in the history.
  expect(page.url()).toMatch(/\/InnKI\/$/);
}

/** Starts signed in, with the account section of the settings open. */
async function openAccountSettings(page: Page, supabase: FakeSupabase): Promise<void> {
  await supabase.serve(page);
  await page.goto('./');
  await openSignIn(page);
  await enter(page, PASSWORD);
  await page.getByRole('button', { name: EMAIL }).click();
  await expect(dialog(page, 'Settings')).toBeVisible();
}

test.describe('Google', () => {
  test('brings the user back signed in, with their unsaved work', async ({ page }) => {
    const supabase = new FakeSupabase({ isGoogleEnabled: true });
    await supabase.serve(page);
    await page.route(PICTURE_URL, (route) => route.fulfill({ path: 'public/icons/icon-192.png' }));
    await openEmptyDraft(page);
    // Right after drawing, before the document is saved by itself.
    await drawWithPen(page, STROKE);
    await openSignIn(page);
    await page.getByRole('button', { name: 'Continue with Google' }).click();

    const offer = dialog(page, 'Move 1 document to your account?');
    await offer.getByRole('button', { name: 'Move to account' }).click();
    await expect(page.getByText('Imported 1 document')).toBeVisible();
    await expectSignedIn(page);
    expect(supabase.documents).toHaveLength(1);
    const picture = page.locator(`img[src="${PICTURE_URL}"]`);
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBe(192);

    await openNotebook(page);
    await page.getByRole('treeitem', { name: 'Untitled' }).click();
    await expectInk(page, ON_STROKE);
  });

  test('can be cancelled without losing anything', async ({ page }) => {
    const supabase = new FakeSupabase({ isGoogleEnabled: true });
    supabase.atGoogle = 'cancel';
    await supabase.serve(page);
    await openEmptyDraft(page);
    await drawWithPen(page, STROKE);
    await openSignIn(page);
    await page.getByRole('button', { name: 'Continue with Google' }).click();

    await expect(page.getByText('Signing in with Google was cancelled.')).toBeVisible();
    expect(page.url()).toMatch(/\/InnKI\/$/);
    await page.keyboard.press('Escape');
    await expect(tab(page, 'Untitled')).toBeVisible();
    await expectInk(page, ON_STROKE);
    await expectSavedElements(page, 1);
  });

  test('is not offered while it is switched off', async ({ page }) => {
    await new FakeSupabase().serve(page);
    await page.goto('./');
    await openSignIn(page);
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeHidden();
  });
});

test('a code from someone else does not sign the visitor in', async ({ page }) => {
  const supabase = new FakeSupabase();
  supabase.addAccount(EMAIL, PASSWORD);
  await supabase.serve(page);
  await page.goto('./?auth=google&code=from-an-attacker');
  await expect(page.getByText('Signing in with Google did not work.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
});

test.describe('signing up with an email that has to be confirmed', () => {
  const signUp = async (page: Page, supabase: FakeSupabase) => {
    await supabase.serve(page);
    await page.goto('./');
    await openSignIn(page);
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.getByRole('checkbox', { name: /I am at least 16/ }).check();
    await enter(page, PASSWORD);
    await expect(dialog(page, 'Confirm your email')).toContainText(EMAIL);
  };

  test('requires ticking the age and terms box before creating an account', async ({ page }) => {
    const supabase = new FakeSupabase({ mustConfirmEmail: true });
    await supabase.serve(page);
    await page.goto('./');
    await openSignIn(page);
    await page.getByRole('button', { name: 'Create an account' }).click();
    await enter(page, PASSWORD);
    await expect(
      page.getByText('Confirm that you are at least 16 and accept the terms.'),
    ).toBeVisible();
    await expect(dialog(page, 'Create an account')).toBeVisible();
  });

  test('asks for the password once the link was opened', async ({ page }) => {
    const supabase = new FakeSupabase({ mustConfirmEmail: true });
    await signUp(page, supabase);
    await expect(page.getByRole('button', { name: /Send again in \d+ s/ })).toBeDisabled();

    await page.goto(supabase.lastLink());
    await expect(page.getByText('Your email is confirmed. Sign in')).toBeVisible();
    await enter(page, PASSWORD);
    await expectSignedIn(page);
  });

  test('does not open an account whose password a stranger chose', async ({ page }) => {
    const supabase = new FakeSupabase({ mustConfirmEmail: true });
    supabase.addAccount(EMAIL, 'chosen by a stranger').isConfirmed = false;
    await signUp(page, supabase);

    await page.goto(supabase.lastLink());
    await enter(page, PASSWORD);
    await expect(page.getByText('Email or password is incorrect.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Forgot password?' })).toBeVisible();
  });

  test('works when the link is opened in another browser', async ({ page, browser, baseURL }) => {
    const supabase = new FakeSupabase({ mustConfirmEmail: true });
    await signUp(page, supabase);

    const elsewhere = await browser.newPage({ baseURL, serviceWorkers: 'block' });
    await supabase.serve(elsewhere);
    await elsewhere.goto(supabase.lastLink());
    await expect(elsewhere.getByText('Your email is confirmed. Sign in')).toBeVisible();
    await enter(elsewhere, PASSWORD);
    await expectSignedIn(elsewhere);
    await elsewhere.close();
  });

  test('sends a new link to someone who signs in too early', async ({ page }) => {
    const supabase = new FakeSupabase({ mustConfirmEmail: true });
    await signUp(page, supabase);
    await page.getByRole('button', { name: 'Back to sign in' }).click();
    await enter(page, PASSWORD);

    await dialog(page, 'Confirm your email').getByRole('button', { name: 'Send again' }).click();
    await expect(page.getByText('Only the newest link works.')).toBeVisible();
    expect(supabase.inbox).toHaveLength(2);
    await page.goto(supabase.lastLink());
    await enter(page, PASSWORD);
    await expectSignedIn(page);
  });

  test('does not tell strangers that an address has an account', async ({ page }) => {
    const supabase = new FakeSupabase({ mustConfirmEmail: true });
    supabase.addAccount(EMAIL, 'the password of its owner');
    await signUp(page, supabase);
    expect(supabase.inbox).toHaveLength(0);
  });
});

test.describe('a forgotten password', () => {
  const askForLink = async (page: Page, supabase: FakeSupabase) => {
    await supabase.serve(page);
    await page.goto('./');
    await openSignIn(page);
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await page.getByLabel('Email', { exact: true }).fill(EMAIL);
    await page.getByRole('button', { name: 'Send link' }).click();
    await expect(dialog(page, 'Look in your inbox')).toContainText(`If ${EMAIL} has an account`);
  };

  test('is replaced through the link in the email', async ({ page }) => {
    const supabase = new FakeSupabase();
    const account = supabase.addAccount(EMAIL, 'forgotten');
    await askForLink(page, supabase);
    await page.goto(supabase.lastLink());

    await dialog(page, 'Choose a new password').getByLabel('New password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Save password' }).click();
    await expect(page.getByText('Your password is saved')).toBeVisible();
    await expectSignedIn(page);
    expect(account.password).toBe(PASSWORD);
  });

  test('needs a new link when this one was opened elsewhere', async ({
    page,
    browser,
    baseURL,
  }) => {
    const supabase = new FakeSupabase();
    supabase.addAccount(EMAIL, 'forgotten');
    await askForLink(page, supabase);

    const elsewhere = await browser.newPage({ baseURL, serviceWorkers: 'block' });
    await supabase.serve(elsewhere);
    await elsewhere.goto(supabase.lastLink());
    const reset = dialog(elsewhere, 'Reset your password');
    await expect(reset).toContainText('only in the browser in which you asked for it');
    await expect(reset.getByRole('button', { name: 'Send link' })).toBeVisible();
    await elsewhere.close();
  });

  test('looks the same for an address without an account', async ({ page }) => {
    const supabase = new FakeSupabase();
    await askForLink(page, supabase);
    expect(supabase.inbox).toHaveLength(0);
  });
});

test.describe('the account settings', () => {
  test('show the plan, and delete the account after a typed confirmation', async ({ page }) => {
    const supabase = new FakeSupabase();
    supabase.addAccount(EMAIL, PASSWORD);
    const api = await stubAccountApi(page);
    await openAccountSettings(page, supabase);
    await expect(page.getByRole('heading', { name: 'Free plan' })).toBeVisible();
    await expect(page.getByText('12 of 100')).toBeVisible();
    await expect(page.getByText('5 MB of 100 MB')).toBeVisible();

    // The last sign-in is too long ago, so the server wants to see the password again.
    api.isSignInTooOld = true;
    await page.getByRole('button', { name: 'Delete account…' }).click();
    const confirmation = dialog(page, 'Delete your account?');
    const button = confirmation.getByRole('button', { name: 'Delete account' });
    await expect(button).toBeDisabled();
    await confirmation.getByRole('textbox').fill(EMAIL);
    await button.click();
    const again = dialog(page, 'Sign in again');
    await expect(again).toBeVisible();
    expect(api.deleted).toEqual([]);

    api.isSignInTooOld = false;
    await again.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await again.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('Your account is deleted')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    expect(api.deleted).toEqual([EMAIL]);
  });

  test('open again after proving with Google that it is still the owner', async ({ page }) => {
    const supabase = new FakeSupabase({ isGoogleEnabled: true });
    const account = supabase.addAccount(EMAIL, PASSWORD);
    account.providers = ['google'];
    const api = await stubAccountApi(page);
    await openAccountSettings(page, supabase);
    api.isSignInTooOld = true;
    await page.getByRole('button', { name: 'Delete account…' }).click();
    await dialog(page, 'Delete your account?').getByRole('textbox').fill(EMAIL);
    await page.getByRole('button', { name: 'Delete account', exact: true }).click();
    await page.getByRole('button', { name: 'Continue with Google' }).click();

    await expect(page.getByText('You signed in again')).toBeVisible();
    await expect(dialog(page, 'Settings').getByText('Delete account…')).toBeVisible();
    expect(api.deleted).toEqual([]);
  });
});

test.describe('unsaved work and signing out', () => {
  const OTHER = 'bob@example.com';
  const SECOND_STROKE = line({ x: 400, y: 500 }, { x: 550, y: 500 });
  const ON_SECOND_STROKE = { x: 470, y: 500 };

  const contentOf = (row: object | undefined) => (row as { content: StoredContent }).content;
  /** How many strokes each document in the account has. */
  const strokes = (supabase: FakeSupabase) =>
    supabase.documents.map((row) => contentOf(row).scene.order.length);

  /** Signs in and draws a stroke, which is saved. */
  const drawSignedIn = async (page: Page, supabase: FakeSupabase) => {
    await openAccountSettings(page, supabase);
    await page.keyboard.press('Escape');
    await createNotebook(page, NOTEBOOK);
    await page.getByRole('main').getByRole('button', { name: 'New draft' }).last().click();
    await expect(tab(page, 'Untitled')).toBeVisible();
    await drawWithPen(page, STROKE);
    await expect.poll(() => strokes(supabase)).toEqual([1]);
  };

  /** What happens to the saves of open documents from now on. */
  const onSave = (page: Page, handle: (content: object) => 'fail' | 'no answer') =>
    page.route(`${SUPABASE_URL}/rest/v1/documents*`, async (route) => {
      const request = route.request();
      if (request.method() !== 'PATCH') return route.fallback();
      if (handle(request.postDataJSON() as object) === 'fail') await route.abort();
    });

  test('another window saves its work first, and nothing is left for the next person', async ({
    page,
    context,
  }) => {
    const supabase = new FakeSupabase();
    supabase.addAccount(EMAIL, PASSWORD);
    supabase.addAccount(OTHER, PASSWORD);
    await stubAccountApi(page);
    await drawSignedIn(page, supabase);

    const second = await context.newPage();
    await supabase.serve(second);
    await stubAccountApi(second);
    await second.goto('./');
    await second.getByRole('button', { name: EMAIL }).click();
    // Not saved yet when the second window signs out.
    await drawWithPen(page, SECOND_STROKE);
    await second.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(second.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    expect(strokes(supabase)).toEqual([2]);

    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'New notebook' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Keep a copy' })).toBeHidden();
    await openSignIn(second);
    await enter(second, PASSWORD, OTHER);
    await expect(second.getByRole('button', { name: 'New notebook' })).toBeVisible();
    await expectSignedIn(second, OTHER);
    await expect(second.getByRole('dialog')).toBeHidden();
    expect(supabase.documents).toHaveLength(1);
  });

  test('a copy is kept only on request, and only its owner can move it', async ({ page }) => {
    const supabase = new FakeSupabase();
    supabase.addAccount(EMAIL, PASSWORD);
    supabase.addAccount(OTHER, PASSWORD);
    await stubAccountApi(page);
    await drawSignedIn(page, supabase);
    await onSave(page, () => 'fail');
    await drawWithPen(page, SECOND_STROKE);
    await expect(page.getByText('“Untitled” is not saved')).toBeVisible();
    await page.getByRole('button', { name: 'Dismiss' }).click();
    await page.getByRole('button', { name: EMAIL }).click();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.getByRole('button', { name: 'Sign out anyway' }).click();

    await expect(page.getByText('“Untitled” has changes that could not be saved')).toBeVisible();
    await expect(page.getByRole('button', { name: 'New notebook' })).toBeVisible();
    await page.getByRole('button', { name: 'Keep a copy' }).click();
    await expect(tab(page, 'Untitled (unsaved copy)')).toBeVisible();
    await expectInk(page, ON_SECOND_STROKE);

    await openSignIn(page);
    await enter(page, PASSWORD, OTHER);
    await expect(page.getByRole('button', { name: 'New notebook' })).toBeVisible();
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.getByRole('button', { name: OTHER }).click();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();

    await openSignIn(page);
    await enter(page, PASSWORD);
    await dialog(page, 'Move 1 document to your account?')
      .getByRole('button', { name: 'Move to account' })
      .click();
    await expect.poll(() => strokes(supabase)).toEqual([1, 2]);
  });

  test('documents on their way into an account do not end up in the next one', async ({ page }) => {
    const supabase = new FakeSupabase();
    supabase.addAccount(EMAIL, PASSWORD);
    supabase.addAccount(OTHER, PASSWORD);
    await stubAccountApi(page);
    await supabase.serve(page);
    await openEmptyDraft(page);
    await drawWithPen(page, STROKE);
    await createDraft(page, 'Untitled 2');
    await drawWithPen(page, STROKE);
    await expectSavedElements(page, 2);

    // The first document takes until somebody else has signed in.
    let isNextHere = () => {};
    const next = new Promise<void>((resolve) => (isNextHere = resolve));
    await page.route(`${SUPABASE_URL}/rest/v1/documents*`, async (route) => {
      if (route.request().method() === 'POST') await next;
      await route.fallback();
    });
    await openSignIn(page);
    await enter(page, PASSWORD);
    await dialog(page, 'Move 2 documents to your account?')
      .getByRole('button', { name: 'Move to account' })
      .click();
    await page.getByRole('button', { name: EMAIL }).click();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await openSignIn(page);
    await enter(page, PASSWORD, OTHER);
    const offer = dialog(page, 'Move 2 documents to your account?');
    await offer.getByRole('button', { name: 'Keep on this device' }).click();
    isNextHere();

    await expect(page.getByText('could not be imported')).toBeVisible();
    const owner = supabase.accounts.find(({ email }) => email === OTHER);
    expect(supabase.documents.filter(({ owner_id }) => owner_id === owner?.id)).toEqual([]);
    await expectSavedElements(page, 2 - supabase.documents.length);
  });

  test('text that was changed in two windows is there in both versions', async ({
    page,
    context,
  }) => {
    const supabase = new FakeSupabase();
    supabase.addAccount(EMAIL, PASSWORD);
    await stubAccountApi(page);
    await openAccountSettings(page, supabase);
    await page.keyboard.press('Escape');
    await createNotebook(page, NOTEBOOK);
    await page.getByRole('main').getByRole('button', { name: 'New draft' }).last().click();
    await expect(tab(page, 'Untitled')).toBeVisible();
    const texts = () =>
      supabase.documents
        .flatMap((row) => Object.values(contentOf(row).scene.elements))
        .map(({ text }: { text: string }) => text);
    const writeAt = async (window: Page, text: string) => {
      await tool(window, 'Text').click();
      await window.mouse.click(500, 500);
      await window.keyboard.press('End');
      await window.keyboard.type(text);
      await window.keyboard.press('Escape');
    };
    await writeAt(page, 'Outline');
    await expect.poll(texts).toEqual(['Outline']);
    const second = await context.newPage();
    await supabase.serve(second);
    await second.goto('./');
    await openNotebook(second);
    await expect(block(second, 'Outline')).toBeVisible();

    await writeAt(second, ' and an hour of work');
    await expect.poll(texts).toEqual(['Outline and an hour of work']);
    await writeAt(page, ' first');
    await expect.poll(texts).toEqual(['Outline first', 'Outline and an hour of work']);
  });

  test('a page that closed during a save does not undo newer work later', async ({
    page,
    context,
  }) => {
    const supabase = new FakeSupabase();
    supabase.addAccount(EMAIL, PASSWORD);
    await stubAccountApi(page);
    await drawSignedIn(page, supabase);
    await onSave(page, (content) => {
      Object.assign(supabase.documents[0] ?? {}, content);
      return 'no answer';
    });
    await drawWithPen(page, SECOND_STROKE);
    await expect.poll(() => strokes(supabase)).toEqual([2]);
    await page.close();

    // On another device, everything is erased.
    const content = contentOf(supabase.documents[0]);
    content.scene = { ...content.scene, elements: {}, order: [] };

    const reopened = await context.newPage();
    await supabase.serve(reopened);
    await reopened.goto('./');
    await openNotebook(reopened);
    await expect(tab(reopened, 'Untitled')).toBeVisible();
    const notes = () =>
      reopened.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('unsaved')));
    await expect.poll(notes).toEqual([]);
    await expectInk(reopened, ON_SECOND_STROKE, false);
    // Longer than it takes until a change is saved.
    await reopened.waitForTimeout(2500);
    expect(strokes(supabase)).toEqual([0]);
  });
});

test.describe('the question whether the developer may read notes', () => {
  const question = (page: Page) => dialog(page, 'May the developer read your notes?');
  const readingSwitch = (page: Page) =>
    page.getByRole('switch', { name: 'The developer may read my notes' });

  test('comes once after the first sign-in, and the answer can be changed', async ({ page }) => {
    const supabase = new FakeSupabase({ asksAboutNotes: true });
    supabase.addAccount(EMAIL, PASSWORD);
    await stubAccountApi(page);
    await supabase.serve(page);
    await openEmptyDraft(page);
    await openSignIn(page);
    await enter(page, PASSWORD);

    await expect(question(page)).toBeVisible();
    // Neither answer looks like the right one.
    const looks = (name: string) =>
      question(page)
        .getByRole('button', { name, exact: true })
        .evaluate((button) => {
          const { backgroundColor, color, borderColor, width } = getComputedStyle(button);
          return { backgroundColor, color, borderColor, width };
        });
    expect(await looks('Yes')).toEqual(await looks('No'));
    await question(page).getByRole('button', { name: 'Yes', exact: true }).click();
    await expect(question(page)).toBeHidden();
    expect(supabase.readingPermissions).toMatchObject([{ is_granted: true, text_version: 1 }]);

    await page.reload();
    await page.getByRole('button', { name: EMAIL }).click();
    await expect(readingSwitch(page)).toBeChecked();
    await expect(question(page)).toBeHidden();
    await readingSwitch(page).click();
    await expect(readingSwitch(page)).not.toBeChecked();
    expect(supabase.readingPermissions).toMatchObject([{ is_granted: false }]);
  });

  test('waits for the offer to move documents, and takes no for an answer', async ({ page }) => {
    const supabase = new FakeSupabase({ isGoogleEnabled: true, asksAboutNotes: true });
    await supabase.serve(page);
    await openEmptyDraft(page);
    await drawWithPen(page, STROKE);
    await openSignIn(page);
    await page.getByRole('button', { name: 'Continue with Google' }).click();

    const keep = page.getByRole('button', { name: 'Keep on this device' });
    await expect(keep).toBeVisible();
    await expect(question(page)).toBeHidden();
    await keep.click();
    await question(page).getByRole('button', { name: 'No', exact: true }).click();
    await expect(question(page)).toBeHidden();
    expect(supabase.readingPermissions).toMatchObject([{ is_granted: false }]);

    await page.reload();
    await expectSignedIn(page);
    await createNotebook(page, 'After');
    await page.getByRole('main').getByRole('button', { name: 'New draft' }).last().click();
    await expect(tab(page, 'Untitled')).toBeVisible();
    await expect(question(page)).toBeHidden();
  });
});

test('users can join the waitlist for Pro and leave it again', async ({ page }) => {
  const supabase = new FakeSupabase();
  supabase.addAccount(EMAIL, PASSWORD);
  await stubAccountApi(page);
  await openAccountSettings(page, supabase);
  await page.getByRole('button', { name: 'Join the waitlist' }).click();
  await expect(page.getByText('You are on the waitlist.')).toBeVisible();
  expect(supabase.waitlist).toHaveLength(1);
  await page.getByRole('button', { name: 'Leave the waitlist' }).click();
  await expect(page.getByRole('button', { name: 'Join the waitlist' })).toBeEnabled();
  expect(supabase.waitlist).toHaveLength(0);
});

test('a used-up plan says when it renews and offers an own AI account', async ({ page }) => {
  const message = 'You have used all 100 questions of this month. You get new ones on 1 January.';
  await stubAgent(page, () => []);
  await page.route(`${API_URL}/api/agent/runs`, (route) =>
    route.fulfill({
      status: 403,
      headers: { 'access-control-allow-origin': '*' },
      json: { error: { code: 'plan_limit', message } },
    }),
  );
  await openEmptyDraft(page);
  await drawWithPen(page, STROKE);
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await page.getByRole('textbox', { name: 'Ask the assistant' }).fill('What is this?');
  await page.getByRole('button', { name: 'Send' }).click();

  const notice = page.getByRole('alert').filter({ hasText: message });
  await expect(notice.getByRole('button', { name: 'Try again' })).toBeHidden();
  await notice.getByRole('button', { name: 'Use your own account' }).click();
  await expect(page.getByRole('dialog').getByText('Connect OpenRouter')).toBeVisible();
});

test('everything can be downloaded, and opened again', async ({ page }) => {
  await openEmptyDraft(page);
  await drawWithPen(page, STROKE);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Account' }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^InnKI \d{4}-\d{2}-\d{2}\.zip$/);

  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open a download…' }).click();
  await (await choosing).setFiles(await download.path());
  await expect(page.getByText(/^1 document is in “Download opened on/)).toBeVisible();
  // The original and its copy.
  await expectSavedElements(page, 2);
});

test('the privacy and terms pages open next to the app', async ({ page }) => {
  await page.goto('./privacy.html');
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy' })).toBeVisible();
  await page.getByRole('link', { name: 'Terms' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Terms' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to InnKI' }).click();
  await expect(page.getByRole('button', { name: 'New notebook' })).toBeVisible();
});
