/** Moves elements to and from the system clipboard and turns pasted images into elements. */
import { nanoid } from 'nanoid';
import { getRepositories } from '@/services/persistence';
import { AddElementsCommand } from '../commands/AddElementsCommand';
import { visibleWorldRect } from '../model/camera';
import { copyElements, pickElements } from '../model/elements';
import { rectCenter, rectUnion } from '../model/geometry';
import type { CanvasElement, ImageElement, Point, Size } from '../model/types';
import { isCanvasElement } from '../model/validation';
import type { SceneStore } from './sceneStore';
import { useToolStore } from './toolStore';
import type { ViewStore } from './viewStore';

const ELEMENTS_FORMAT = 'application/x-innki-elements+json';
/** A pasted image takes up at most this share of the visible area. */
const MAX_VIEWPORT_SHARE = 0.8;

/** Returns false when there is nothing to copy. */
export function copySelection(
  store: SceneStore,
  clipboard: Pick<DataTransfer, 'setData'>,
): boolean {
  const { scene, selection } = store.getState();
  if (selection.length === 0) return false;
  clipboard.setData(ELEMENTS_FORMAT, JSON.stringify(pickElements(scene, selection)));
  return true;
}

/**
 * Elements copied from a canvas of this app, or an empty list. Other web pages can write this format
 * too, so invalid elements are dropped. So are locked ones: this app never copies any, and the user
 * could not select them to remove them again.
 */
export function readElements(clipboard: Pick<DataTransfer, 'getData'>): CanvasElement[] {
  return parseList(clipboard.getData(ELEMENTS_FORMAT))
    .filter(isCanvasElement)
    .filter((element) => !element.locked);
}

export function pasteElements(store: SceneStore, view: ViewStore, elements: CanvasElement[]): void {
  const bounds = rectUnion(elements);
  if (!bounds) return;
  const from = rectCenter(bounds);
  const to = viewportCenter(view);
  addAndSelect(store, copyElements(elements, { x: to.x - from.x, y: to.y - from.y }), 'Paste');
}

/** Stores the image as an asset and places it in the middle of the screen. */
export async function pasteImage(store: SceneStore, view: ViewStore, image: File): Promise<void> {
  // Decoding first, so that a broken file is rejected before it is stored.
  const bitmap = await createImageBitmap(image);
  const size = fitImage(bitmap, view);
  bitmap.close();
  const assetId = await getRepositories().assets.put(image, { contentType: image.type });
  const center = viewportCenter(view);
  const element: ImageElement = {
    id: nanoid(),
    type: 'image',
    author: 'user',
    createdAt: Date.now(),
    x: center.x - size.width / 2,
    y: center.y - size.height / 2,
    ...size,
    assetId,
  };
  addAndSelect(store, [element], 'Paste image');
}

function parseList(json: string): unknown[] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? value : [];
  } catch {
    // Empty when the clipboard holds something else, or not JSON at all.
    return [];
  }
}

function addAndSelect(store: SceneStore, elements: CanvasElement[], label: string): void {
  // The lasso can move what was just pasted to where it belongs.
  useToolStore.getState().setTool('lasso');
  store.getState().execute(new AddElementsCommand(elements, label));
  store.getState().setSelection(elements.map((element) => element.id));
}

function viewportCenter(view: ViewStore): Point {
  const { camera, viewport } = view.getState();
  return rectCenter(visibleWorldRect(camera, viewport));
}

/** Natural size in CSS pixels (screenshots have device pixels), reduced to fit the screen. */
function fitImage(bitmap: Size, view: ViewStore): Size {
  const { camera, viewport } = view.getState();
  const visible = visibleWorldRect(camera, viewport);
  const scale = Math.min(
    1 / window.devicePixelRatio,
    (visible.width * MAX_VIEWPORT_SHARE) / bitmap.width,
    (visible.height * MAX_VIEWPORT_SHARE) / bitmap.height,
  );
  return { width: bitmap.width * scale, height: bitmap.height * scale };
}
