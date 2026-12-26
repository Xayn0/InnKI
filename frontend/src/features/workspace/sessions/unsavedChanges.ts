import {
  isCanvasElement,
  type Camera,
  type CanvasElement,
  type ElementId,
  type PaperStyle,
  type SceneData,
} from '@/features/canvas';
import {
  fingerprint,
  includesSave,
  isSameButMoved,
  placeBelow,
  type DocumentContent,
  type SaveMark,
  type StoredChatMessage,
} from '@/services/persistence';

export interface DocumentState {
  scene: SceneData;
  thread: StoredChatMessage[];
}

export interface SentState extends DocumentState {
  mark: SaveMark;
}

interface ElementChange {
  id: ElementId;

  before?: string;

  after?: CanvasElement;
}

interface ChangeStep {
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

interface LegacyNote {
  changed?: unknown[];
  removed?: ElementId[];
  camera?: Camera | null;
}

const UNKNOWN = 'unknown';

export function isSameState(a: DocumentState, b: DocumentState): boolean {
  return a.scene === b.scene && isSameThread(a.thread, b.thread);
}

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

  const elements = note.changed
    .filter(isCanvasElement)
    .map((after) => ({ id: after.id, before: UNKNOWN, after }));
  return { steps: [{ elements, newMessages: [], removedMessages: [] }], camera };
}

export interface AppliedChanges extends DocumentState {
  conflicts: number;
}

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

function mergeMessages(stored: StoredChatMessage[], steps: ChangeStep[]): StoredChatMessage[] {
  const removed = new Set(steps.flatMap(({ removedMessages }) => removedMessages));
  const known = new Set(stored.map(({ id }) => id));
  const added = steps.flatMap(({ newMessages }) => newMessages).filter(({ id }) => !known.has(id));
  if (added.length === 0 && !stored.some(({ id }) => removed.has(id))) return stored;

  return [...stored, ...added]
    .filter(({ id }) => !removed.has(id))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
