/**
 * Public contract of an open canvas, for other features (AI assistant, workspace, PDF).
 *
 * The canvas feature owns rendering, input and undo history. Other features never reach into
 * its internals: they get a CanvasHandle for a document and talk to it through this interface.
 */
import type { Command } from './commands/Command';
import type { CanvasElement, ElementId, Point, Rect, SceneData } from './model/types';

/**
 * A pending AI proposal drawn as a "ghost" over the canvas until the user accepts or rejects it,
 * like an inline diff in a code editor.
 */
export interface PreviewItem {
  proposalId: string;
  /** Elements to draw as ghosts: new content, or the replacement version of an edited block. */
  elements: CanvasElement[];
  /** Existing elements this proposal removes or replaces (drawn faded / struck through). */
  replacesIds: ElementId[];
  /** Where the proposal is, while it shows nothing: the user looks at the original. */
  area?: Rect;
}

/** A raster image of a world region, produced for the AI's vision input. */
export interface CanvasSnapshot {
  /** Base64 without a data: URL prefix. */
  imageBase64: string;
  mediaType: 'image/png' | 'image/jpeg' | 'image/webp';
  /** The world rectangle the image covers. Pixel (0,0) is worldRect's top-left. */
  worldRect: Rect;
  widthPx: number;
  heightPx: number;
}

export interface CanvasHandle {
  readonly documentId: string;

  getScene(): SceneData;
  getSelection(): ElementId[];
  /** The world rectangle currently visible in the viewport. */
  getViewportWorldRect(): Rect;

  /** The part of it that the toolbar leaves free. New content belongs here. */
  getReadableWorldRect(): Rect;

  /**
   * The top left corner of the paper of a draft, in world units. There is nothing to the left of it or
   * above it, so new content must not go there. It stays the same while the document is open. Null for
   * a PDF, which has no such edges. (Optional only for the stand-ins in tests.)
   */
  getPaperCorner?(): Point | null;

  /** Screen pixels per world unit. */
  getZoom(): number;
  /** Smoothly return to 100%. */
  resetZoom(): void;

  /** Apply a command through the undo history. */
  execute(command: Command): void;

  /** Replace the whole preview layer (all pending AI proposals for this canvas). */
  setPreview(items: PreviewItem[]): void;

  /** Smoothly pan/zoom so that `rect` is visible (used to reveal AI output that lands offscreen). */
  revealRect(rect: Rect): void;

  /**
   * Render a world region (ink, PDF pages, images; blocks as labeled boxes) to an image whose
   * longest side is at most `maxSidePx`. Pending proposals are shown like the rest.
   */
  renderSnapshot(region: Rect, options: { maxSidePx: number }): Promise<CanvasSnapshot>;

  /** Notified after any scene, selection or camera change. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

/**
 * To be dispatched on a canvas when its left edge has moved on the screen by `detail` pixels, for
 * example because a side panel closed. Its content then stays where the user sees it.
 */
export const EDGE_MOVED = 'canvasedgemoved';

declare global {
  interface HTMLElementEventMap {
    [EDGE_MOVED]: CustomEvent<number>;
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Registry: open canvases register themselves so features can find them by document id.      */
/* ------------------------------------------------------------------------------------------ */

const handles = new Map<string, CanvasHandle>();
const registryListeners = new Set<() => void>();

export function registerCanvas(handle: CanvasHandle): () => void {
  handles.set(handle.documentId, handle);
  registryListeners.forEach((listener) => listener());
  return () => {
    if (handles.get(handle.documentId) === handle) handles.delete(handle.documentId);
    registryListeners.forEach((listener) => listener());
  };
}

export function getCanvas(documentId: string): CanvasHandle | undefined {
  return handles.get(documentId);
}

export function subscribeToCanvasRegistry(listener: () => void): () => void {
  registryListeners.add(listener);
  return () => registryListeners.delete(listener);
}
