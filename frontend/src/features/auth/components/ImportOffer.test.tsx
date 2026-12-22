import { createClient } from '@supabase/supabase-js';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createEmptyScene } from '@/features/canvas/model/types';
import {
  connectAccount,
  disconnectAccount,
  getRepositories,
  listDocumentsOnDevice,
  type Database,
} from '@/services/persistence';
import { TooltipProvider, Toaster } from '@/shared/ui';
import { authStore } from '../state/authStore';
import { ImportOffer } from './ImportOffer';

const USER = { id: 'user-1', email: 'ada@example.com' };

async function createGuestDraft(title: string) {
  const content = { scene: createEmptyScene(), camera: null, thread: [] };
  await getRepositories().workspace.createDocument({
    kind: 'draft',
    title,
    folderId: null,
    content,
  });
}

function signInAndRender() {
  authStore.setState({ status: 'signed-in', user: USER });
  return render(
    <TooltipProvider>
      <ImportOffer />
      <Toaster />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  disconnectAccount();
});

afterEach(async () => {
  cleanup();
  disconnectAccount();
  const { workspace } = getRepositories();
  for (const { id } of await workspace.listDocuments()) await workspace.deleteDocument(id);
});

it('stays quiet when there is nothing to import', async () => {
  signInAndRender();
  await listDocumentsOnDevice();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('asks once, and again only when new documents were created', async () => {
  await createGuestDraft('Sets');
  const first = signInAndRender();
  await userEvent.click(await screen.findByRole('button', { name: 'Keep on this device' }));
  expect(await listDocumentsOnDevice()).toHaveLength(1);
  first.unmount();

  const second = signInAndRender();
  await listDocumentsOnDevice();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  second.unmount();

  await createGuestDraft('Graphs');
  signInAndRender();
  expect(await screen.findByRole('dialog')).toHaveAccessibleName(
    'Move 1 document to your account?',
  );
});

it('reports a failed import and keeps the local documents', async () => {
  await createGuestDraft('Sets');
  const rejectAll = async () => new Response('{}', { status: 401 });
  const client = createClient<Database>('http://supabase.test', 'publishable-key', {
    global: { fetch: rejectAll },
  });
  connectAccount(client, USER.id);

  signInAndRender();
  await userEvent.click(await screen.findByRole('button', { name: 'Move to account' }));

  expect(await screen.findByText('Your documents could not be imported')).toBeInTheDocument();
  expect(await listDocumentsOnDevice()).toHaveLength(1);
});
