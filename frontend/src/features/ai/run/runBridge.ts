import { getCanvas, subscribeToCanvasRegistry } from '@/features/canvas';
import type { DocumentKind } from '@/services/persistence';
import type { AnswerStyle, DocumentSection } from '../protocol';

const controllers = new Map<string, AbortController>();
const keyOf = (documentId: string, threadId: string) => `${documentId}/${threadId}`;

export function startRun(documentId: string, threadId: string): AbortController {
  const controller = new AbortController();
  controllers.set(keyOf(documentId, threadId), controller);
  return controller;
}

export function endRun(documentId: string, threadId: string): void {
  controllers.delete(keyOf(documentId, threadId));
}

export function stopRun(documentId: string, threadId: string): void {
  controllers.get(keyOf(documentId, threadId))?.abort();
}

const views = new Map<HTMLElement, string>();

export function registerAnswerView(documentId: string, element: HTMLElement): () => void {
  views.set(element, documentId);
  return () => views.delete(element);
}

export function isAnswerVisible(documentId: string): boolean {
  return [...views].some(
    ([element, shownDocument]) =>
      shownDocument === documentId &&
      element.closest('[inert]') === null &&
      element.checkVisibility({ visibilityProperty: true }),
  );
}

type Listener = (documentId: string) => void;
const changeListeners = new Set<Listener>();

export function onChangePlaced(listener: Listener): () => void {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

export function announceChange(documentId: string): void {
  for (const listener of changeListeners) listener(documentId);
}

export interface NewDocument {
  style: AnswerStyle;
  title: string;
  sections: readonly DocumentSection[];
}

export interface DocumentOrigin {
  documentId: string;
  isAutomatic: boolean;
}

export type CreateDocument = (document: NewDocument, origin: DocumentOrigin) => Promise<boolean>;

let creator: CreateDocument | null = null;

export function setDocumentCreator(create: CreateDocument): void {
  creator = create;
}

export async function createDocument(
  document: NewDocument,
  origin: DocumentOrigin,
): Promise<boolean> {
  return (await creator?.(document, origin)) ?? false;
}

export function followCanvas(documentId: string, onChange: () => void): () => void {
  let unsubscribe = getCanvas(documentId)?.subscribe(onChange);
  const stopFollowing = subscribeToCanvasRegistry(() => {
    unsubscribe?.();
    unsubscribe = getCanvas(documentId)?.subscribe(onChange);
    onChange();
  });
  return () => {
    unsubscribe?.();
    stopFollowing();
  };
}

const BUSY_MS = 3000;
const INPUT_EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'wheel'] as const;

export class InputWatch {
  private lastInput = -Infinity;
  private readonly listeners = new AbortController();

  constructor() {
    const options = { capture: true, passive: true, signal: this.listeners.signal };
    for (const event of INPUT_EVENTS) window.addEventListener(event, this.onInput, options);
  }

  isBusy(): boolean {
    return performance.now() - this.lastInput < BUSY_MS;
  }

  stop(): void {
    this.listeners.abort();
  }

  private readonly onInput = (event: Event): void => {
    const isHover = event.type === 'pointermove' && (event as PointerEvent).buttons === 0;
    if (isHover && (event as PointerEvent).pointerType !== 'pen') return;
    this.lastInput = performance.now();
  };
}

export interface OtherNote {
  id: string;
  title: string;
  kind: DocumentKind;
  folder: string;
}

export interface NoteLibrary {
  list(): OtherNote[];
  choose(notes: readonly OtherNote[]): Promise<OtherNote | null>;
}

let library: NoteLibrary | null = null;
let isChoosing = false;

export function setNoteLibrary(supplied: NoteLibrary): void {
  library = supplied;
}

export function otherNotes(documentId: string): OtherNote[] {
  return library?.list().filter(({ id }) => id !== documentId) ?? [];
}

export async function letUserChoose(notes: readonly OtherNote[]): Promise<OtherNote | null> {
  const focused = document.activeElement;
  isChoosing = true;
  try {
    return (await library?.choose(notes)) ?? null;
  } finally {
    isChoosing = false;
    if (focused instanceof HTMLElement) focused.focus();
  }
}

export function isUserChoosing(): boolean {
  return isChoosing;
}
