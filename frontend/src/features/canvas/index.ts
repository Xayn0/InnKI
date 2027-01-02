export * from './model/types';
export * from './model/geometry';
export { markBounds, noteSize } from './model/annotation';
export { inkWidth, pressureFor } from './model/inkWidth';
export { moveElement, occupiedAreas, pickElements, sceneElements } from './model/elements';
export {
  canScaleElement,
  canScaleElements,
  clampScaleToPaper,
  computeCornerScale,
  cornerPoint,
  MAX_RESIZE_SCALE,
  MIN_RESIZE_DIMENSION,
  MIN_RESIZE_SCALE,
  oppositeCorner,
  scaleElement,
  scaleElementsAboutAnchor,
  scaledRect,
  type ResizeCorner,
} from './model/scale';
export { createStrokeElement } from './model/stroke';
export * from './api';
export { isCanvasElement, readScene } from './model/validation';

export type { Command } from './commands/commands';
export { AddElementsCommand } from './commands/commands';
export { BatchCommand } from './commands/commands';
export { RemoveElementsCommand } from './commands/commands';
export { UpdateElementsCommand } from './commands/commands';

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

export { markShapes, marksInPaintOrder, type MarkShape, type PathStep } from './engine/markShapes';
export { paintMarksOnWhite } from './engine/paintMarks';
export { prepareStrokePaths } from './engine/strokePath';
export { ElementContent, type ContentElement } from './components/ElementContent';
export { renderSnapshot } from './snapshot/renderSnapshot';
export { renderSvg } from './snapshot/renderSvg';

export { CanvasView, type CanvasViewProps } from './components/CanvasView';
