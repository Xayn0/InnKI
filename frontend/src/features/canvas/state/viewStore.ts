/**
 * Per-view state that is never saved or undone: camera, viewport size and what the pointer is
 * currently doing. One store per mounted CanvasView, so two views can show the same document.
 *
 * It changes on every pointer move, so React components must either select a value that rarely
 * changes or follow it through a ref (see hooks/useFollowView.ts).
 */
import { createStore, type StoreApi } from 'zustand';
import type { Command } from '../commands/Command';
import type { StrokeStyle } from '../model/stroke';
import type { Camera, ElementId, Point, Size, TextElement } from '../model/types';

/** What the active tool is doing. Exactly one gesture can be in progress at a time. */
export type Interaction =
  | { kind: 'idle' }
  /** `points` are absolute world samples. */
  | { kind: 'drawing'; points: number[]; style: StrokeStyle }
  | { kind: 'erasing'; ids: ReadonlySet<ElementId>; at: Point; radius: number }
  | { kind: 'lassoing'; path: Point[] }
  /** The selected elements are shown shifted by `offset` until the drag ends. */
  | { kind: 'moving'; offset: Point };

export const IDLE: Interaction = { kind: 'idle' };

/** The text element being typed. It is in the scene for as long as it is not empty. */
export interface TextEdit {
  /** As it was when the editor opened. */
  element: TextElement;
  /** The one undo step that holds everything typed so far. Null before the first change. */
  step: Command | null;
}

export interface ViewState {
  camera: Camera;
  /** Size of the canvas in CSS pixels; zero until it has been laid out. */
  viewport: Size;
  interaction: Interaction;
  editing: TextEdit | null;
}

export type ViewStore = StoreApi<ViewState>;

export function createViewStore(camera: Camera): ViewStore {
  return createStore<ViewState>()(() => ({
    camera,
    viewport: { width: 0, height: 0 },
    interaction: IDLE,
    editing: null,
  }));
}
