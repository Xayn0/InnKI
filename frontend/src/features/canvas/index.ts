/**
 * Public API of the canvas feature. See docs/ARCHITECTURE.md §3.1.
 *
 * Other features import from here only (model/types.ts and model/geometry.ts are the exceptions).
 */
export * from './model/types';
export * from './model/geometry';
export { markBounds, noteSize } from './model/annotation';
export { inkWidth, pressureFor } from './model/inkWidth';
export { moveElement, occupiedAreas, pickElements, sceneElements } from './model/elements';
export { createStrokeElement } from './model/stroke';
export * from './api';
export { isCanvasElement, readScene } from './model/validation';

export type { Command } from './commands/Command';
export { AddElementsCommand } from './commands/AddElementsCommand';
export { BatchCommand } from './commands/BatchCommand';
export { RemoveElementsCommand } from './commands/RemoveElementsCommand';
export { UpdateElementsCommand } from './commands/UpdateElementsCommand';

export { createSceneStore, type SceneState, type SceneStore } from './state/sceneStore';
export { CANVAS_SHORTCUTS } from './state/shortcuts';
export { useToolStore } from './state/toolStore';
export { isWriting, pauseInWriting } from './state/writing';

export {
  clusterStrokes,
  groupIntoRows,
  inReadingOrder,
  type InkCluster,
} from './layout/clusterStrokes';
export { capitalHeight, letterHeights, median } from './layout/writingSize';
export { writingLines, type WritingLine } from './layout/writingLines';
export {
  findPlacement,
  findPlacementIn,
  type Limits,
  type PlacementRequest,
  type PlacementSide,
} from './layout/findPlacement';

export {
  registerRasterProvider,
  type RasterDetail,
  type RasterProvider,
  type RasterElement,
} from './engine/rasterProviders';

/* For downloads, PDFs and pictures that are read without InnKI. */
export { markShapes, marksInPaintOrder, type MarkShape, type PathStep } from './engine/markShapes';
export { paintMarksOnWhite } from './engine/paintMarks';
export { prepareStrokePaths } from './engine/strokePath';
export { ElementContent, type ContentElement } from './components/ElementContent';
export { renderSnapshot } from './snapshot/renderSnapshot';
export { renderSvg } from './snapshot/renderSvg';

export { CanvasView, type CanvasViewProps } from './components/CanvasView';
