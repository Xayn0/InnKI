import { createStore, type StoreApi } from 'zustand';
import type { Command } from '../commands/commands';
import type { ResizeCorner } from '../model/scale';
import type { StrokeStyle } from '../model/stroke';
import type { Camera, ElementId, Point, Rect, Size, TextElement } from '../model/types';

export type Interaction =
  | { kind: 'idle' }
  | { kind: 'drawing'; points: number[]; style: StrokeStyle }
  | { kind: 'erasing'; ids: ReadonlySet<ElementId>; at: Point; radius: number }
  | { kind: 'lassoing'; path: Point[] }
  | { kind: 'moving'; offset: Point }
  | { kind: 'resizing'; corner: ResizeCorner; origin: Rect; anchor: Point; scale: number };

export const IDLE: Interaction = { kind: 'idle' };

export interface TextEdit {
  element: TextElement;

  step: Command | null;
}

export interface ViewState {
  camera: Camera;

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
