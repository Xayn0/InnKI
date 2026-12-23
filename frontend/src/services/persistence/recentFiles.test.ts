import { expect, it } from 'vitest';
import { ensureFiles, rememberFile } from './recentFiles';
import { createTestRepositories } from './testFixtures';
import type { AssetStore } from './types';

const { assets } = createTestRepositories();
const picture = (text: string) => new Blob([text], { type: 'image/png' });

it('stores a file again that was shown on this page and then deleted', async () => {
  const id = await assets.put(picture('shown'), { contentType: 'image/png' });
  await assets.get(id);
  await assets.delete(id);

  expect(await ensureFiles([id], assets)).toEqual([]);
  const file = await assets.get(id);
  expect([file.type, await file.text()]).toEqual(['image/png', 'shown']);
});

it('fetches a file from where it was before, and names those that nobody has', async () => {
  const before = createTestRepositories().assets;
  const id = await before.put(picture('never shown'), { contentType: 'image/png' });

  expect(await ensureFiles([id, 'gone'], assets, before)).toEqual(['gone']);
  expect(await (await assets.get(id)).text()).toBe('never shown');
});

it('does not call a file missing when the account cannot be reached', async () => {
  const offline: AssetStore = {
    ...assets,
    get: () => Promise.reject(new Error('offline')),
  };
  expect(await ensureFiles(['somewhere'], offline)).toEqual([]);
});

it('forgets the files that were used longest ago, to save memory', async () => {
  const megabytes = (count: number) => new Blob([new Uint8Array(count * 1024 * 1024)]);
  rememberFile('old', picture('old'));
  rememberFile('large', megabytes(40));
  rememberFile('larger', megabytes(30));

  expect(await ensureFiles(['old', 'large', 'larger'], assets)).toEqual(['old', 'large']);
});
