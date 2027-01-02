import type { Command } from './commands/commands';
import type { CanvasElement, ElementId, Point, Rect, SceneData } from './model/types';

export interface PreviewItem {
  proposalId: string;

  elements: CanvasElement[];

  replacesIds: ElementId[];

  area?: Rect;
}

export interface SnapshotRegionTag {
  id: string;
  bounds: Rect;
  kind:
    | 'frame'
    | 'divider'
    | 'ink'
    | 'ai'
    | 'block'
    | 'text'
    | 'image'
    | 'pdf-page'
    | 'annotation'
    | 'pending';
}

export interface SnapshotOptions {
  maxSidePx: number;
  showRuler?: boolean;
  regionTags?: readonly SnapshotRegionTag[];
}

export interface CanvasSnapshot {
  imageBase64: string;
  mediaType: 'image/png' | 'image/jpeg' | 'image/webp';

  worldRect: Rect;
  widthPx: number;
  heightPx: number;
}

export interface CanvasHandle {
  readonly documentId: string;

  getScene(): SceneData;
  getSelection(): ElementId[];

  getViewportWorldRect(): Rect;

  getReadableWorldRect(): Rect;

  getPaperCorner(): Point | null;

  getZoom(): number;

  resetZoom(): void;

  execute(command: Command): void;

  setPreview(items: PreviewItem[]): void;

  revealRect(rect: Rect): void;

  renderSnapshot(region: Rect, options: SnapshotOptions): Promise<CanvasSnapshot>;

  subscribe(listener: () => void): () => void;
}

export const EDGE_MOVED = 'canvasedgemoved';

declare global {
  interface HTMLElementEventMap {
    [EDGE_MOVED]: CustomEvent<number>;
  }
}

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
