import { afterEach, expect, it, vi } from 'vitest';
import { getRepositories } from '@/services/persistence';
import { hasNoteAccess, setNoteAccess, useNoteAccessStore } from './noteAccess';

vi.mock('@/services/persistence', () => ({ getRepositories: vi.fn(), useRepositories: vi.fn() }));

function signIn(accountId?: string) {
  vi.mocked(getRepositories).mockReturnValue({ accountId } as ReturnType<typeof getRepositories>);
}

afterEach(() => useNoteAccessStore.setState({ allowedBy: [] }));

it('is given by each account for itself', () => {
  signIn('ada');
  expect(hasNoteAccess()).toBe(false);
  setNoteAccess(true);
  expect(hasNoteAccess()).toBe(true);

  signIn('ben');
  expect(hasNoteAccess()).toBe(false);
  signIn();
  expect(hasNoteAccess()).toBe(false);

  signIn('ada');
  expect(hasNoteAccess()).toBe(true);
  setNoteAccess(false);
  expect(hasNoteAccess()).toBe(false);
});
