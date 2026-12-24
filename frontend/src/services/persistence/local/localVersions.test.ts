import { beforeEach, expect, it, vi } from 'vitest';
import { DAY_MS } from '../lib/retention';
import { AUTO_INTERVAL_MS } from '../lib/versionRules';
import { contentWith, createTestRepositories, imageElement, textElement } from '../testFixtures';
import type { VersionReason } from '../types';
import type { LocalRepositories } from './createLocalRepositories';

let now: number;
let repositories: LocalRepositories;
let documentId: string;

beforeEach(async () => {
  now = Date.parse('2026-12-24T12:00:00.000Z');
  repositories = createTestRepositories(undefined, () => now);
  const document = await repositories.workspace.createDocument({
    kind: 'draft',
    title: 'Draft',
    folderId: null,
    content: contentWith([]),
  });
  documentId = document.id;
});

const sceneWith = (...ids: string[]) => contentWith(ids.map((id) => textElement(id))).scene;
const save = (reason: VersionReason, scene = sceneWith()) =>
  repositories.history.saveVersion({ documentId, reason, scene });
const list = () => repositories.history.listVersions(documentId);
const storeFile = () => repositories.assets.put(new Blob(['image']), { contentType: 'image/png' });
const isStored = (file: string) =>
  repositories.assets.get(file).then(
    () => true,
    () => false,
  );

it('keeps new states, newest first', async () => {
  await save('open', sceneWith());
  await save('open', sceneWith());
  now += AUTO_INTERVAL_MS / 2;
  await save('auto', sceneWith('a'));
  await save('before-restore', sceneWith('a'));
  now += AUTO_INTERVAL_MS;
  await save('auto', sceneWith('a', 'b'));

  const versions = await list();
  expect(versions.map(({ reason }) => reason)).toEqual(['auto', 'before-restore', 'open']);
  const { scene } = await repositories.history.loadVersion(versions[1]?.id ?? '');
  expect(scene).toEqual(sceneWith('a'));
});

it('keeps the picture of an old version until that is deleted, too', async () => {
  const file = await storeFile();
  const content = contentWith([imageElement('image', file)]);
  await repositories.workspace.saveContent(documentId, content);
  await save('open', content.scene);
  await repositories.workspace.saveContent(documentId, contentWith([]));
  await repositories.workspace.deleteDocument(documentId);
  expect(await isStored(file)).toBe(true);

  const [version] = await list();
  await repositories.history.deleteVersion(version?.id ?? '');
  expect(await isStored(file)).toBe(false);
});

it('thins out older versions along with their files', async () => {
  const [morning, evening] = [await storeFile(), await storeFile()];
  now -= 3 * DAY_MS;
  await save('open', contentWith([imageElement('image', morning)]).scene);
  now += AUTO_INTERVAL_MS;
  await save('auto', contentWith([imageElement('image', evening)]).scene);
  now += 3 * DAY_MS;
  await save('auto', sceneWith('today'));

  expect(await list()).toHaveLength(2);
  expect(await isStored(morning)).toBe(false);
  expect(await isStored(evening)).toBe(true);
});

it('gives up the older half when the browser is full', async () => {
  for (const id of ['a', 'b', 'c', 'd']) {
    await save('open', sceneWith(id));
    now += AUTO_INTERVAL_MS;
  }
  const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  await save('auto', sceneWith('e'));
  put.mockRestore();

  const versions = await list();
  expect(versions).toHaveLength(3);
  const { scene } = await repositories.history.loadVersion(versions[0]?.id ?? '');
  expect(scene).toEqual(sceneWith('e'));
});
