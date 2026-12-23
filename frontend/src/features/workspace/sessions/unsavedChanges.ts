/**
 * A note of what is not saved yet, for when the page closes. The browser cuts off the saves of a
 * closing page, but a write to localStorage is done at once. That storage is small, so the note
 * holds only the elements that changed since the last save. It is applied when the document is
 * opened again in this browser.
 */
import {
  isCanvasElement,
  type Camera,
  type CanvasElement,
  type ElementId,
  type SceneData,
} from '@/features/canvas';
import { readStorage, removeStorage, writeStorage } from '@/shared/lib/storage';

export interface UnsavedChanges {
  /** New and changed elements. */
  changed: CanvasElement[];
  removed: ElementId[];
  camera: Camera | null;
}

export function noteUnsavedChanges(
  documentId: string,
  saved: SceneData,
  current: SceneData,
  camera: Camera | null,
): void {
  const changes: UnsavedChanges = {
    // Elements are never modified in place, so another object means another content.
    changed: current.order.flatMap((id) => {
      const element = current.elements[id];
      return element && element !== saved.elements[id] ? [element] : [];
    }),
    removed: saved.order.filter((id) => !(id in current.elements)),
    camera,
  };
  writeStorage(storageKey(documentId), JSON.stringify(changes));
}

export function readUnsavedChanges(documentId: string): UnsavedChanges | null {
  try {
    const note = JSON.parse(readStorage(storageKey(documentId)) ?? 'null') as UnsavedChanges | null;
    return note && { ...note, changed: note.changed.filter(isCanvasElement) };
  } catch {
    // Not written by this version of the app.
    return null;
  }
}

export function applyUnsavedChanges(
  saved: SceneData,
  { changed, removed }: UnsavedChanges,
): SceneData {
  const elements = { ...saved.elements };
  for (const element of changed) elements[element.id] = element;
  for (const id of removed) delete elements[id];
  const order = new Set([...saved.order, ...changed.map(({ id }) => id)]);
  return { ...saved, elements, order: [...order].filter((id) => id in elements) };
}

/** Call once the changes are saved, or when nobody wants them any more. */
export function forgetUnsavedChanges(documentId: string): void {
  removeStorage(storageKey(documentId));
}

function storageKey(documentId: string): string {
  return `innki.unsaved.${documentId}`;
}
