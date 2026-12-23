/**
 * What is not saved yet, described so that it can be applied to another version of the document. A page
 * that closes notes it down in this browser (see deviceNotes.ts), and whoever opens the document next
 * applies it. By then, the document may have been changed elsewhere, so the note says what every change
 * was based on:
 *
 *   - What nobody else has touched is changed as noted.
 *   - An edit beats a removal, whoever made which.
 *   - What was edited on both sides is kept twice, the noted version below the other one.
 *   - A save may have arrived although the page did not live to hear of it. Its mark in the document
 *     tells, and then the changes that it contained are not applied again.
 */
import {
  isCanvasElement,
  moveElement,
  rectUnion,
  type Camera,
  type CanvasElement,
  type ElementId,
  type PaperStyle,
  type SceneData,
} from '@/features/canvas';
import {
  includesSave,
  type DocumentContent,
  type SaveMark,
  type StoredChatMessage,
} from '@/services/persistence';
import { fingerprint } from './fingerprint';

/** The part of a document that is worth saving on its own. */
export interface DocumentState {
  scene: SceneData;
  thread: StoredChatMessage[];
}

/** A state that was sent to the repository, which has not confirmed it. */
export interface SentState extends DocumentState {
  mark: SaveMark;
}

interface ElementChange {
  id: ElementId;
  /** Fingerprint of the element that was changed. Missing if there was none. */
  before?: string;
  /** Missing if the element was removed. */
  after?: CanvasElement;
}

/** From one state to the next. */
interface ChangeStep {
  /** The save that sent it. Missing for what was never sent. */
  mark?: SaveMark;
  elements: ElementChange[];
  paper?: { before: PaperStyle; after: PaperStyle };
  newMessages: StoredChatMessage[];
  removedMessages: string[];
}

export interface UnsavedChanges {
  steps: ChangeStep[];
  camera: Camera | null;
}

/** A note of the version before this one: it did not say what the changes were based on. */
interface LegacyNote {
  changed?: unknown[];
  removed?: ElementId[];
  camera?: Camera | null;
}

/** Matches no element, so whatever is there now counts as changed by somebody else. */
const UNKNOWN = 'unknown';
/** Between an element and its other version below. */
const COPY_GAP = 24;

export function isSameState(a: DocumentState, b: DocumentState): boolean {
  // Elements are never modified in place, so another object means another content.
  return a.scene === b.scene && isSameThread(a.thread, b.thread);
}

/** Messages do not change once they are there, so their ids tell. */
function isSameThread(a: StoredChatMessage[], b: StoredChatMessage[]): boolean {
  const ids = new Set(a.map(({ id }) => id));
  return ids.size === b.length && b.every(({ id }) => ids.has(id));
}

export function describeChanges(
  saved: DocumentState,
  sent: SentState[],
  current: DocumentState,
  camera: Camera | null,
): UnsavedChanges {
  const states: Array<DocumentState & { mark?: SaveMark }> = [saved, ...sent, current];
  const steps = states.slice(1).map((state, index) => {
    // The list of states is longer by one than what is left of it here.
    const previous = states[index] ?? saved;
    return { mark: state.mark, ...changesBetween(previous, state) };
  });
  return { steps, camera };
}

function changesBetween(from: DocumentState, to: DocumentState): Omit<ChangeStep, 'mark'> {
  const ids = new Set([...from.scene.order, ...to.scene.order]);
  const known = new Set(from.thread.map(({ id }) => id));
  const kept = new Set(to.thread.map(({ id }) => id));
  const paper = { before: from.scene.paper, after: to.scene.paper };
  return {
    paper: paper.before === paper.after ? undefined : paper,
    elements: [...ids]
      .filter((id) => from.scene.elements[id] !== to.scene.elements[id])
      .map((id) => ({
        id,
        before: fingerprint(from.scene.elements[id]),
        after: to.scene.elements[id],
      })),
    newMessages: to.thread.filter(({ id }) => !known.has(id)),
    removedMessages: from.thread.map(({ id }) => id).filter((id) => !kept.has(id)),
  };
}

/** Reads what a note contains, also one of an earlier version. Null if there is nothing usable. */
export function readChanges(value: unknown): UnsavedChanges | null {
  try {
    return parseChanges(value as (Partial<UnsavedChanges> & LegacyNote) | null);
  } catch (error) {
    console.error('A note of unsaved changes could not be read', error);
    return null;
  }
}

function parseChanges(note: (Partial<UnsavedChanges> & LegacyNote) | null): UnsavedChanges | null {
  const camera = note?.camera ?? null;
  if (Array.isArray(note?.steps)) {
    const steps = note.steps.map((step) => ({
      ...step,
      elements: step.elements.filter(({ after }) => after === undefined || isCanvasElement(after)),
    }));
    return { steps, camera };
  }
  if (!Array.isArray(note?.changed)) return null;
  // Without the state before, an old note can only add: it must not replace or remove newer work.
  const elements = note.changed
    .filter(isCanvasElement)
    .map((after) => ({ id: after.id, before: UNKNOWN, after }));
  return { steps: [{ elements, newMessages: [], removedMessages: [] }], camera };
}

export interface AppliedChanges extends DocumentState {
  /** How many elements were edited on both sides and are there twice now. */
  conflicts: number;
}

/** Applies the changes to what is stored now. The same changes can be applied again without harm. */
export function applyChanges(
  { scene, thread, saves }: DocumentContent,
  { steps }: UnsavedChanges,
): AppliedChanges {
  const open = steps.filter(({ mark }) => mark === undefined || !includesSave({ saves }, mark));
  const elements = { ...scene.elements };
  const conflicts: CanvasElement[] = [];

  for (const { id, before, after } of combine(open)) {
    const stored = elements[id];
    const [found, wanted] = [fingerprint(stored), fingerprint(after)];
    if (found === wanted || before === wanted) continue;
    if (found === before) {
      if (after) elements[id] = after;
      else delete elements[id];
    } else if (after && !stored) {
      elements[id] = after;
    } else if (after && stored && !isSameButMoved(after, stored)) {
      conflicts.push(after);
    }
  }
  for (const copy of placeBelow(conflicts)) elements[copy.id] ??= copy;

  const order = [...new Set([...scene.order, ...Object.keys(elements)])];
  const applied: SceneData = {
    ...scene,
    elements,
    order: order.filter((id) => id in elements),
    paper: open.reduce(
      (current, { paper }) => (paper?.before === current ? paper.after : current),
      scene.paper,
    ),
  };
  return {
    // The same object means that there is nothing to save.
    scene: isSameScene(applied, scene) ? scene : applied,
    thread: mergeMessages(thread, open),
    conflicts: conflicts.length,
  };
}

function isSameScene(a: SceneData, b: SceneData): boolean {
  return (
    a.paper === b.paper &&
    a.order.length === b.order.length &&
    a.order.every((id) => a.elements[id] === b.elements[id])
  );
}

export function joinChanges(changes: UnsavedChanges[]): UnsavedChanges {
  return {
    steps: changes.flatMap(({ steps }) => steps),
    camera: changes.findLast(({ camera }) => camera !== null)?.camera ?? null,
  };
}

/** What the changes contain by themselves, for when their document is gone. */
export function contentOfChanges(
  { steps, camera }: UnsavedChanges,
  empty: SceneData,
): DocumentContent {
  const elements = combine(steps).flatMap(({ after }) => after ?? []);
  const scene: SceneData = {
    ...empty,
    elements: Object.fromEntries(elements.map((element) => [element.id, element])),
    order: elements.map(({ id }) => id),
  };
  return { scene, camera, thread: mergeMessages([], steps) };
}

/** One change per element, from before the first step to after the last. */
function combine(steps: ChangeStep[]): ElementChange[] {
  const changes = new Map<ElementId, ElementChange>();
  for (const { elements } of steps) {
    for (const change of elements) {
      const { before } = changes.get(change.id) ?? change;
      changes.set(change.id, { ...change, before });
    }
  }
  return [...changes.values()];
}

/** Where something is matters less than what it is: the newer place is taken, without a copy. */
function isSameButMoved(a: CanvasElement, b: CanvasElement): boolean {
  return fingerprint({ ...a, x: 0, y: 0 }) === fingerprint({ ...b, x: 0, y: 0 });
}

/** Moves the elements as one, so that writing stays together. Applied twice, their ids are the same. */
function placeBelow(elements: CanvasElement[]): CanvasElement[] {
  const bounds = rectUnion(elements);
  if (!bounds) return [];
  const offset = { x: 0, y: bounds.height + COPY_GAP };
  return elements.map((element) => ({
    ...moveElement(element, offset),
    id: `${element.id}~${fingerprint(element)}`,
    groupId: element.groupId && `${element.groupId}~copy`,
  }));
}

function mergeMessages(stored: StoredChatMessage[], steps: ChangeStep[]): StoredChatMessage[] {
  const removed = new Set(steps.flatMap(({ removedMessages }) => removedMessages));
  const known = new Set(stored.map(({ id }) => id));
  const added = steps.flatMap(({ newMessages }) => newMessages).filter(({ id }) => !known.has(id));
  if (added.length === 0 && !stored.some(({ id }) => removed.has(id))) return stored;
  // A question and its answer have the same time, and stay in order because sorting is stable.
  return [...stored, ...added]
    .filter(({ id }) => !removed.has(id))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
