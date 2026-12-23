/** Small builders for canvas elements, shared by the unit tests in this feature. */
import { createStrokeElement, type StrokeStyle } from '../model/stroke';
import type {
  BlockElement,
  CanvasElement,
  PdfPageElement,
  Point,
  Rect,
  SceneData,
  StrokeElement,
  TextElement,
} from '../model/types';

const PEN: StrokeStyle = { tool: 'pen', color: 'ink.default', size: 2, simulatePressure: false };

export function sceneOf(...elements: CanvasElement[]): SceneData {
  return {
    version: 1,
    paper: 'dots',
    order: elements.map((element) => element.id),
    elements: Object.fromEntries(elements.map((element) => [element.id, element])),
  };
}

/** A pen stroke through the given world points. */
export function strokeOf(id: string, points: Point[], style: Partial<StrokeStyle> = {}) {
  const samples = points.flatMap(({ x, y }) => [x, y, 0.5]);
  return { ...createStrokeElement(samples, { ...PEN, ...style }), id };
}

/** A stroke whose bounding box is exactly `rect` (its diagonal). */
export function strokeInRect(id: string, rect: Rect): StrokeElement {
  return {
    ...strokeOf(id, [
      { x: rect.x, y: rect.y },
      { x: rect.x + rect.width, y: rect.y + rect.height },
    ]),
    ...rect,
  };
}

export function blockOf(id: string, rect: Rect): BlockElement {
  return {
    id,
    type: 'block',
    author: 'ai',
    createdAt: 0,
    data: { kind: 'markdown', markdown: id },
    ...rect,
  };
}

export function textOf(id: string, text: string, position: Point = { x: 0, y: 0 }): TextElement {
  return {
    id,
    type: 'text',
    author: 'user',
    createdAt: 0,
    text,
    fontSize: 20,
    color: 'ink.default',
    width: 10 * text.length,
    height: 28,
    ...position,
  };
}

export function pageOf(id: string, rect: Rect): PdfPageElement {
  return {
    id,
    type: 'pdf-page',
    author: 'user',
    createdAt: 0,
    locked: true,
    assetId: 'asset',
    pageNumber: 1,
    ...rect,
  };
}
