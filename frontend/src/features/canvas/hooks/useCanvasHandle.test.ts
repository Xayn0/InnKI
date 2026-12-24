import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { getCanvas } from '../api';
import { AddElementsCommand } from '../commands/AddElementsCommand';
import { CameraController } from '../engine/CameraController';
import { createEmptyScene } from '../model/types';
import { createSceneStore, type SceneStore } from '../state/sceneStore';
import { createViewStore } from '../state/viewStore';
import { blockOf, sceneOf } from '../testing/fixtures';
import { useCanvasHandle } from './useCanvasHandle';

const block = blockOf('a', { x: 0, y: 0, width: 10, height: 10 });

/** Mounts the handle of one canvas view looking at world x = `cameraX`. */
function mountCanvas(store: SceneStore, cameraX: number) {
  const root = document.createElement('div');
  const view = createViewStore({ x: cameraX, y: 0, zoom: 1 });
  const context = { store, view, camera: new CameraController(store, view) };
  const { unmount } = renderHook(() => useCanvasHandle('doc', { current: root }, context));
  return { root, view, unmount };
}

const visibleX = () => getCanvas('doc')?.getViewportWorldRect().x;

describe('useCanvasHandle', () => {
  it('is available only while the canvas is mounted', () => {
    const { unmount } = mountCanvas(createSceneStore(createEmptyScene()), 5);
    expect(visibleX()).toBe(5);
    unmount();
    expect(getCanvas('doc')).toBeUndefined();
  });

  it('reports scene, selection and camera changes, but not proposals', () => {
    const store = createSceneStore(createEmptyScene());
    const { view, unmount } = mountCanvas(store, 0);
    const listener = vi.fn();
    const unsubscribe = getCanvas('doc')?.subscribe(listener);

    getCanvas('doc')?.setPreview([]);
    expect(listener).not.toHaveBeenCalled();
    getCanvas('doc')?.execute(new AddElementsCommand([block]));
    store.getState().setSelection(['a']);
    view.setState({ camera: { x: 9, y: 0, zoom: 1 } });
    expect(listener).toHaveBeenCalledTimes(3);

    unsubscribe?.();
    store.getState().setSelection([]);
    expect(listener).toHaveBeenCalledTimes(3);
    unmount();
  });

  it('follows the view in use when a document is open twice', () => {
    const store = createSceneStore(createEmptyScene());
    const left = mountCanvas(store, 1);
    const right = mountCanvas(store, 2);
    expect(visibleX()).toBe(2);

    left.root.dispatchEvent(new Event('pointerdown'));
    expect(visibleX()).toBe(1);

    left.unmount();
    expect(visibleX()).toBe(2);
    right.unmount();
    expect(getCanvas('doc')).toBeUndefined();
  });

  it('tells where the paper begins, and no area beyond it', () => {
    const old = blockOf('a', { x: -100, y: 0, width: 10, height: 10 });
    const { view, unmount } = mountCanvas(createSceneStore(sceneOf(old)), -900);
    view.setState({ viewport: { width: 1000, height: 800 } });
    expect(getCanvas('doc')?.getPaperCorner?.()).toEqual({ x: -132, y: 0 });
    expect(getCanvas('doc')?.getReadableWorldRect().x).toBe(-132);
    unmount();
  });
});
