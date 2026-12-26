import { nanoid } from 'nanoid';
import { ensureFiles, getRepositories, PersistenceError, trackWork } from '@/services/persistence';
import { toast } from '@/shared/ui';
import { AddElementsCommand } from '../commands/commands';
import { visibleWorldRect } from '../model/camera';
import { copyElements, pickElements } from '../model/elements';
import { rectCenter } from '../model/geometry';
import { contentBounds, moveOntoPaper, stopAtEdge } from '../model/paper';
import type { CanvasElement, ImageElement, Point, Size } from '../model/types';
import { isCanvasElement } from '../model/validation';
import type { SceneStore } from './sceneStore';
import { useToolStore } from './toolStore';
import type { ViewStore } from './viewStore';

const ELEMENTS_FORMAT = 'application/x-innki-elements+json';

const MAX_VIEWPORT_SHARE = 0.8;

export function copySelection(
  store: SceneStore,
  clipboard: Pick<DataTransfer, 'setData'>,
): boolean {
  const { scene, selection } = store.getState();
  if (selection.length === 0) return false;
  clipboard.setData(ELEMENTS_FORMAT, JSON.stringify(pickElements(scene, selection)));
  return true;
}

export function readElements(clipboard: Pick<DataTransfer, 'getData'>): CanvasElement[] {
  return parseList(clipboard.getData(ELEMENTS_FORMAT))
    .filter(isCanvasElement)
    .filter((element) => !element.locked);
}

export function pasteElements(store: SceneStore, view: ViewStore, elements: CanvasElement[]): void {
  const bounds = contentBounds(elements);
  if (!bounds) return;
  const from = rectCenter(bounds);
  const to = viewportCenter(view);
  const offset = { x: to.x - from.x, y: to.y - from.y };
  const copies = copyElements(elements, stopAtEdge(elements, offset, store.getState().paperCorner));
  const files = filesFromElsewhere(store, copies);
  if (files.length === 0) addAndSelect(store, copies, 'Paste');
  else void trackWork(store, pasteWithFiles(store, copies, files));
}

function filesFromElsewhere(store: SceneStore, elements: CanvasElement[]): string[] {
  const { scene } = store.getState();
  const known = new Set(Object.values(scene.elements).flatMap(fileOf));
  return [...new Set(elements.flatMap(fileOf))].filter((id) => !known.has(id));
}

async function pasteWithFiles(
  store: SceneStore,
  elements: CanvasElement[],
  files: string[],
): Promise<void> {
  let missing = files;
  let reason = 'Its original was deleted. Copy the image again from somewhere else.';
  try {
    missing = await ensureFiles(files, getRepositories().assets);
  } catch (error) {
    console.error('Storing a copied image failed', error);
    reason = error instanceof PersistenceError ? error.message : 'Please try again.';
  }
  const complete = elements.filter(
    (element) => !fileOf(element).some((id) => missing.includes(id)),
  );
  if (complete.length > 0) addAndSelect(store, complete, 'Paste');
  if (complete.length < elements.length) {
    toast.error('An image could not be pasted', { description: reason });
  }
}

function fileOf(element: CanvasElement): string[] {
  return 'assetId' in element ? [element.assetId] : [];
}

export function pasteImage(store: SceneStore, view: ViewStore, image: File): Promise<void> {
  return trackWork(store, storeAndPlace(store, view, image));
}

async function storeAndPlace(store: SceneStore, view: ViewStore, image: File): Promise<void> {
  const { assets } = getRepositories();

  const bitmap = await createImageBitmap(image);
  const size = fitImage(bitmap, view);
  bitmap.close();
  const assetId = await assets.put(image, { contentType: image.type });
  const center = viewportCenter(view);
  const position = { x: center.x - size.width / 2, y: center.y - size.height / 2 };
  const element: ImageElement = {
    id: nanoid(),
    type: 'image',
    author: 'user',
    createdAt: Date.now(),
    ...moveOntoPaper(position, store.getState().paperCorner),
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
    return [];
  }
}

function addAndSelect(store: SceneStore, elements: CanvasElement[], label: string): void {
  useToolStore.getState().setTool('lasso');
  store.getState().execute(new AddElementsCommand(elements, label));
  store.getState().setSelection(elements.map((element) => element.id));
}

function viewportCenter(view: ViewStore): Point {
  const { camera, viewport } = view.getState();
  return rectCenter(visibleWorldRect(camera, viewport));
}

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
