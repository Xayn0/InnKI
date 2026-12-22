/**
 * Public API of the canvas feature. See docs/ARCHITECTURE.md §3.1.
 *
 * CONTRACT STUB: the signatures below are the agreed contract. The canvas-engine owner replaces
 * the stub implementations (marked "stub") with real modules and re-exports them from here.
 */
import type { ReactNode } from 'react';
import type { StoreApi } from 'zustand';
import type { PreviewItem } from './api';
import type { Command } from './commands/Command';
import type {
  Camera,
  CanvasElement,
  ElementId,
  Point,
  Rect,
  SceneData,
  Size,
  StrokeElement,
} from './model/types';

export * from './model/types';
export * from './model/geometry';
export * from './api';
export type { Command } from './commands/Command';
export {
  registerRasterProvider,
  getRasterProvider,
  type RasterProvider,
  type RasterElement,
} from './engine/rasterProviders';

/* ---------------------------------- Store ------------------------------------------------ */

export interface SceneState {
  scene: SceneData;
  selection: ElementId[];
  preview: PreviewItem[];
  canUndo: boolean;
  canRedo: boolean;
  execute(command: Command): void;
  undo(): void;
  redo(): void;
  setSelection(ids: ElementId[]): void;
  setPreview(items: PreviewItem[]): void;
}

export type SceneStore = StoreApi<SceneState>;

/** stub */
export function createSceneStore(_initial: SceneData): SceneStore {
  throw new Error('createSceneStore: not implemented yet');
}

/* ---------------------------------- Commands --------------------------------------------- */

/** stub: appends elements to the end of the paint order. */
export class AddElementsCommand implements Command {
  readonly label: string;
  readonly elements: CanvasElement[];
  constructor(elements: CanvasElement[], label = 'Add elements') {
    this.elements = elements;
    this.label = label;
  }
  apply(scene: SceneData): SceneData {
    return scene;
  }
  revert(scene: SceneData): SceneData {
    return scene;
  }
}

/** stub */
export class RemoveElementsCommand implements Command {
  readonly label: string;
  private constructor(label: string) {
    this.label = label;
  }
  static fromScene(_scene: SceneData, _ids: ElementId[], label = 'Remove elements') {
    return new RemoveElementsCommand(label);
  }
  apply(scene: SceneData): SceneData {
    return scene;
  }
  revert(scene: SceneData): SceneData {
    return scene;
  }
}

/** stub: replaces elements by id, remembering the previous versions for undo. */
export class UpdateElementsCommand implements Command {
  readonly label: string;
  private constructor(label: string) {
    this.label = label;
  }
  static fromScene(_scene: SceneData, _updated: CanvasElement[], label = 'Update elements') {
    return new UpdateElementsCommand(label);
  }
  apply(scene: SceneData): SceneData {
    return scene;
  }
  revert(scene: SceneData): SceneData {
    return scene;
  }
}

/** stub: applies child commands in order, reverts them in reverse order. */
export class BatchCommand implements Command {
  readonly commands: Command[];
  readonly label: string;
  constructor(commands: Command[], label: string) {
    this.commands = commands;
    this.label = label;
  }
  apply(scene: SceneData): SceneData {
    return scene;
  }
  revert(scene: SceneData): SceneData {
    return scene;
  }
}

/* ---------------------------------- Layout ----------------------------------------------- */

export type PlacementSide = 'auto' | 'right' | 'below' | 'left' | 'above';

export interface PlacementRequest {
  /** World rect the new content relates to. */
  anchor: Rect;
  /** Size of the new content in world units. */
  size: Size;
  /** Occupied areas the content must not overlap. */
  obstacles: Rect[];
  preferred: PlacementSide;
  /** Minimum clearance to the anchor and obstacles. Default 24. */
  gap?: number;
  /** Positions inside this rect are preferred (soft constraint). */
  viewport?: Rect;
}

/** stub: returns the top-left world position for the new content. */
export function findPlacement(request: PlacementRequest): Point {
  return { x: request.anchor.x + request.anchor.width + (request.gap ?? 24), y: request.anchor.y };
}

export interface InkCluster {
  /** "ink-1", "ink-2", ... in reading order (top-to-bottom, then left-to-right). */
  id: string;
  elementIds: ElementId[];
  bounds: Rect;
}

/** stub */
export function clusterStrokes(_strokes: StrokeElement[], _options?: { gap?: number }): InkCluster[] {
  return [];
}

/* ---------------------------------- View ------------------------------------------------- */

export interface CanvasViewProps {
  documentId: string;
  store: SceneStore;
  initialCamera: Camera | null;
  /** Called as the camera moves (callers debounce before persisting). */
  onCameraChange?: (camera: Camera) => void;
  /** Rendered at the top-right of each pending AI proposal (the accept/reject pill). */
  renderPreviewActions?: (proposalId: string) => ReactNode;
  /** The user tapped "Ask AI" on the current selection; `anchor` is its screen rect. */
  onAskAboutSelection?: (anchor: DOMRect) => void;
}

/** stub */
export function CanvasView(_props: CanvasViewProps): ReactNode {
  return null;
}
