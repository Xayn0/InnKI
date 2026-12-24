import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getRepositories, unfinishedWork } from '@/services/persistence';
import { useToastStore } from '@/shared/ui/toastStore';
import type { ImageElement } from '../model/types';
import { pageOf, sceneOf, strokeInRect } from '../testing/fixtures';
import { copySelection, pasteElements, pasteImage, readElements } from './clipboard';
import { createSceneStore } from './sceneStore';
import { createViewStore } from './viewStore';

const RECT = { x: 0, y: 0, width: 40, height: 20 };
const stroke = strokeInRect('stroke', RECT);

const clipboardWith = (data: string) => ({ getData: () => data });

describe('readElements', () => {
  it('returns what was copied from a canvas', () => {
    const store = createSceneStore(sceneOf(stroke));
    store.getState().setSelection(['stroke']);
    let copied = '';
    copySelection(store, { setData: (_format, data) => (copied = data) });
    expect(readElements(clipboardWith(copied))).toEqual([stroke]);
  });

  it('drops invalid elements written by another web page and keeps the valid ones', () => {
    const forged = { ...stroke, type: 'text', text: 5, fontSize: 16 };
    const json = JSON.stringify([forged, null, stroke]);
    expect(readElements(clipboardWith(json))).toEqual([stroke]);
  });

  it('drops locked elements, which could not be removed again', () => {
    expect(readElements(clipboardWith(JSON.stringify([pageOf('page', RECT)])))).toEqual([]);
  });

  it.each(['', 'not JSON', '{}', 'null'])('ignores %j', (data) => {
    expect(readElements(clipboardWith(data))).toEqual([]);
  });
});

describe('pictures', () => {
  const { assets } = getRepositories();
  const file = () => new File(['picture'], 'picture.png', { type: 'image/png' });
  const view = createViewStore({ x: 0, y: 0, zoom: 1 });
  const imageOf = (assetId: string): ImageElement => ({
    ...RECT,
    id: 'image',
    type: 'image',
    author: 'user',
    createdAt: 0,
    assetId,
  });
  const pasted = (store: ReturnType<typeof createSceneStore>) =>
    Object.values(store.getState().scene.elements);

  beforeEach(() => useToastStore.setState({ toasts: [] }));

  it('are stored again if the document that they were copied from is gone', async () => {
    const assetId = await assets.put(file(), { contentType: 'image/png' });
    // The original is on the canvas, and then its document is deleted.
    await assets.get(assetId);
    await assets.delete(assetId);

    const store = createSceneStore(sceneOf());
    pasteElements(store, view, [imageOf(assetId), stroke]);
    await unfinishedWork(store);
    expect(pasted(store).map(({ type }) => type)).toEqual(['image', 'stroke']);
    expect(await (await assets.get(assetId)).text()).toBe('picture');
  });

  it('are left out with a message if nobody has the file any more', async () => {
    const store = createSceneStore(sceneOf());
    pasteElements(store, view, [imageOf('deleted elsewhere'), stroke]);
    await unfinishedWork(store);
    expect(pasted(store).map(({ type }) => type)).toEqual(['stroke']);
    expect(useToastStore.getState().toasts[0]?.message).toBe('An image could not be pasted');
  });

  it('are pasted at once next to their original', () => {
    const store = createSceneStore(sceneOf(imageOf('here')));
    pasteElements(store, view, [imageOf('here')]);
    expect(pasted(store)).toHaveLength(2);
  });

  it('are announced while they are being stored, so that the document waits for them', async () => {
    vi.stubGlobal('createImageBitmap', async () => ({ width: 10, height: 10, close: () => {} }));
    const store = createSceneStore(sceneOf());
    const pasting = pasteImage(store, view, file());
    expect(unfinishedWork(store)).not.toBeNull();
    await pasting;
    expect(pasted(store)).toHaveLength(1);
    expect(unfinishedWork(store)).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe('pasting at the corner of the paper', () => {
  it('stops at the edges and keeps the arrangement', () => {
    const store = createSceneStore(sceneOf());
    const view = createViewStore({ x: -24, y: -76, zoom: 1 });
    view.setState({ viewport: { width: 100, height: 100 } });
    pasteElements(store, view, [
      strokeInRect('a', { x: 100, y: 100, width: 200, height: 100 }),
      strokeInRect('b', { x: 250, y: 180, width: 100, height: 60 }),
    ]);
    expect(Object.values(store.getState().scene.elements)).toMatchObject([
      { x: 0, y: 0 },
      { x: 150, y: 80 },
    ]);
  });
});

it('pastes although the browser has no room left for settings', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  });
  const store = createSceneStore(sceneOf());
  pasteElements(store, createViewStore({ x: 0, y: 0, zoom: 1 }), [stroke]);
  expect(store.getState().scene.order).toHaveLength(1);
  vi.restoreAllMocks();
});
