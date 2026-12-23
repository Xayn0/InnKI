/** What users decide about their notes and the waitlist, down to the requests to Supabase. */
import { createClient } from '@supabase/supabase-js';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AuthUser } from '@/features/auth';
import type { Database } from '@/services/persistence';
import { Toaster, TooltipProvider } from '@/shared/ui';
import { READING_TEXT_VERSION } from '../lib/readingText';
import { ReadingQuestion } from './ReadingQuestion';
import { ReadingSection } from './ReadingSection';
import { WaitlistSection } from './WaitlistSection';

type Row = Record<string, unknown>;

const { auth, database } = vi.hoisted(() => ({
  auth: { user: null as AuthUser | null },
  /** The rows of the signed-in user, by table. Null stands for a server that has a problem. */
  database: { rows: {} as Record<string, Row | undefined> | null },
}));

vi.mock('@/features/auth', () => ({
  useAuth: () => auth,
  supabase: createClient<Database>('http://supabase.test', 'publishable-key', {
    global: { fetch: async (input, init) => answer(new URL(String(input)), init) },
  }),
}));

function answer({ pathname }: URL, init: RequestInit = {}): Response {
  const { rows } = database;
  if (!rows) return Response.json({ message: 'broken' }, { status: 500 });
  const table = pathname.replace('/rest/v1/', '');
  if (init.method === 'POST') {
    rows[table] = { answered_at: 'now', joined_at: 'now', ...JSON.parse(String(init.body)) };
  }
  if (init.method === 'DELETE') rows[table] = undefined;
  return Response.json(rows[table] ? [rows[table]] : []);
}

function show(surface: 'question' | 'settings', hasPro = false) {
  const { user } = auth;
  if (!user) throw new Error('Nobody is signed in.');
  const settings = (
    <>
      <ReadingSection user={user} />
      <WaitlistSection user={user} hasPro={hasPro} />
    </>
  );
  return render(
    <TooltipProvider>
      {surface === 'question' ? <ReadingQuestion /> : settings}
      <Toaster />
    </TooltipProvider>,
  );
}

const question = () => screen.findByRole('dialog', { name: 'May the developer read your notes?' });
const readingSwitch = () => screen.getByRole('switch', { name: 'The developer may read my notes' });
const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const answered = (isGranted: boolean) => ({
  is_granted: isGranted,
  text_version: READING_TEXT_VERSION,
});

beforeEach(() => {
  database.rows = {};
  // Someone else each time, because what was loaded for a user is kept.
  const id = crypto.randomUUID();
  auth.user = { id, email: 'ada@example.com', hasPassword: true, hasGoogle: false };
});

it.each([
  ['Yes', true],
  ['No', false],
])('stores %s with the version of the text, and does not ask again', async (name, isGranted) => {
  const first = show('question');
  await question();
  await click(name);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(database.rows?.reading_permissions).toMatchObject(answered(isGranted));

  first.unmount();
  show('settings');
  expect(readingSwitch()).toHaveAttribute('aria-checked', String(isGranted));
});

it('counts closing the question as no', async () => {
  show('question');
  await question();
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await waitFor(() => expect(database.rows?.reading_permissions).toMatchObject(answered(false)));
});

it('does not take Enter for an answer, because neither button is preselected', async () => {
  show('question');
  expect(await question()).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(await question()).toBeInTheDocument();
  expect(database.rows?.reading_permissions).toBeUndefined();
});

it('asks again when the text has changed since the answer', async () => {
  const row = { ...answered(true), text_version: READING_TEXT_VERSION - 1 };
  database.rows = { reading_permissions: row };
  show('question');
  expect(await question()).toBeInTheDocument();
});

it('does not ask when the answer cannot be loaded, and says so in the settings', async () => {
  database.rows = null;
  show('question');
  show('settings');
  expect(await screen.findByText(/Your answer could not be loaded/)).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('keeps the question open when the answer cannot be saved', async () => {
  show('question');
  await question();
  database.rows = null;
  await click('Yes');
  expect(await screen.findByText('Your answer could not be saved')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Yes' })).toBeEnabled();
});

it('lets users change their mind in the settings', async () => {
  database.rows = { reading_permissions: answered(true) };
  show('settings');
  await waitFor(() => expect(readingSwitch()).toHaveAttribute('aria-checked', 'true'));
  await userEvent.click(readingSwitch());
  await waitFor(() => expect(readingSwitch()).toHaveAttribute('aria-checked', 'false'));
  expect(database.rows.reading_permissions).toMatchObject(answered(false));
});

it('joins the waitlist and leaves it again', async () => {
  show('settings');
  const join = await screen.findByRole('button', { name: 'Join the waitlist' });
  await waitFor(() => expect(join).toBeEnabled());
  await userEvent.click(join);
  expect(await screen.findByText(/You are on the waitlist/)).toBeInTheDocument();
  expect(database.rows?.pro_waitlist).toMatchObject({ user_id: auth.user?.id });

  await click('Leave the waitlist');
  expect(await screen.findByRole('button', { name: 'Join the waitlist' })).toBeEnabled();
  expect(database.rows?.pro_waitlist).toBeUndefined();
});

it('lets people who have Pro by now leave the waitlist, but not join it', async () => {
  database.rows = { pro_waitlist: { joined_at: 'now' } };
  show('settings', true);
  await userEvent.click(await screen.findByRole('button', { name: 'Leave the waitlist' }));
  await waitFor(() => expect(screen.queryByText('Pro is planned')).not.toBeInTheDocument());
  expect(database.rows.pro_waitlist).toBeUndefined();
});
