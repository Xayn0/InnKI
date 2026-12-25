import { beforeEach, expect, it } from 'vitest';
import type { StudyRepository, StudySession } from '../types';
import { createLocalStudy } from './localStudy';

const SESSION: StudySession = {
  id: 'session',
  notebookId: null,
  title: 'Sets',
  plan: 'freestyle',
  startsAt: '2026-12-23T09:00:00.000Z',
  plannedMinutes: null,
  goals: [],
  studiedSeconds: 0,
  reviewedAt: null,
};

let study: StudyRepository;

beforeEach(async () => {
  study = createLocalStudy(crypto.randomUUID());
  await study.addSession(SESSION);
});

it('stores, changes and deletes sessions', async () => {
  await study.updateSession('session', { title: 'Subsets' });
  expect(await study.listSessions()).toEqual([{ ...SESSION, title: 'Subsets' }]);
  await study.deleteSession('session');
  expect(await study.listSessions()).toEqual([]);
});

it('never forgets time that another window has counted', async () => {
  await study.recordStudied('session', 600);
  await study.recordStudied('session', 300);
  await study.addSession(SESSION);
  expect((await study.listSessions())[0]?.studiedSeconds).toBe(600);
});

it('says when a session is gone', async () => {
  await expect(study.recordStudied('other', 1)).rejects.toMatchObject({ code: 'not-found' });
  await expect(study.updateSession('other', {})).rejects.toMatchObject({ code: 'not-found' });
});
