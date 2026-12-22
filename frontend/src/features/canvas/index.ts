/**
 * Public API of the canvas feature. See docs/ARCHITECTURE.md §3.1.
 *
 * Other features import from here only (the pure contract file model/types.ts is the exception).
 */
export * from './model/types';
export * from './model/geometry';
export * from './api';

export type { Command } from './commands/Command';
export { AddElementsCommand } from './commands/AddElementsCommand';
export { BatchCommand } from './commands/BatchCommand';
export { RemoveElementsCommand } from './commands/RemoveElementsCommand';
export { UpdateElementsCommand } from './commands/UpdateElementsCommand';

export { createSceneStore, type SceneState, type SceneStore } from './state/sceneStore';
export { useToolStore } from './state/toolStore';

export { clusterStrokes, type InkCluster } from './layout/clusterStrokes';
export { findPlacement, type PlacementRequest, type PlacementSide } from './layout/findPlacement';

export {
  registerRasterProvider,
  getRasterProvider,
  type RasterProvider,
  type RasterElement,
} from './engine/rasterProviders';

export { CanvasView, type CanvasViewProps } from './components/CanvasView';
