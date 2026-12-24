/**
 * Checks canvas data that comes from outside the running app: the clipboard, which any web page can
 * write to, and stored documents. One broken element would keep its whole document from being
 * shown, so whatever is invalid is dropped and the rest is kept.
 *
 * Documents outlive app versions: a field added to an element later has to be optional here.
 */
import type {
  AnnotationStyle,
  Author,
  BlockData,
  CanvasElement,
  ElementType,
  GraphSpec,
  InkTool,
  PaperStyle,
  SceneData,
} from './types';

type Fields = Record<string, unknown>;

/** Far beyond any drawing, but small enough that sums and products stay finite. */
const MAX_COORDINATE = 1e9;

const isAuthor = oneOf<Author>({ user: true, ai: true });
const isInkTool = oneOf<InkTool>({ pen: true, highlighter: true });
const isPaper = oneOf<PaperStyle>({ blank: true, dots: true, grid: true, lines: true });
const isGraphLayout = oneOf<GraphSpec['layout']>({
  circle: true,
  layered: true,
  grid: true,
  force: true,
});
const isAnnotationStyle = oneOf<AnnotationStyle>({
  circle: true,
  underline: true,
  arrow: true,
  highlight: true,
  check: true,
  cross: true,
});

/** The scene without its invalid parts. Valid elements are kept as they are, not copied. */
export function readScene(value: unknown): SceneData {
  const stored = isRecord(value) ? value : {};
  const elements: SceneData['elements'] = Object.fromEntries(
    Object.entries(isRecord(stored.elements) ? stored.elements : {}).flatMap(([id, element]) =>
      isCanvasElement(element) && element.id === id ? [[id, element]] : [],
    ),
  );
  const order: unknown[] = Array.isArray(stored.order) ? stored.order : [];
  return {
    version: 1,
    elements,
    // An element that is missing from the order would be saved but never shown.
    order: [...new Set([...order, ...Object.keys(elements)])].filter(
      (id): id is string => isText(id) && Object.hasOwn(elements, id),
    ),
    paper: isPaper(stored.paper) ? stored.paper : 'dots',
  };
}

export function isCanvasElement(value: unknown): value is CanvasElement {
  return (
    isRecord(value) &&
    isText(value.id) &&
    isAuthor(value.author) &&
    isNumber(value.createdAt) &&
    isOptional(value.locked, isFlag) &&
    isOptional(value.groupId, isText) &&
    isCoordinate(value.x) &&
    isCoordinate(value.y) &&
    isLength(value.width) &&
    isLength(value.height) &&
    isKeyOf(ELEMENT_CHECKS, value.type) &&
    ELEMENT_CHECKS[value.type](value)
  );
}

/** The fields that only elements of one type have. */
const ELEMENT_CHECKS: Record<ElementType, (element: Fields) => boolean> = {
  stroke: ({ tool, color, size, points, simulatePressure }) =>
    isInkTool(tool) &&
    isText(color) &&
    isLength(size) &&
    isFlag(simulatePressure) &&
    isListOf(points, isCoordinate) &&
    points.length > 0 &&
    points.length % 3 === 0,
  text: ({ text, fontSize, color }) => isText(text) && isLength(fontSize) && isText(color),
  block: ({ data, scale }) =>
    isOptional(scale, isScale) &&
    isRecord(data) &&
    isOptional(data.title, isText) &&
    isKeyOf(BLOCK_CHECKS, data.kind) &&
    BLOCK_CHECKS[data.kind](data),
  annotation: ({ style, color, note, noteOffset, scale }) =>
    isAnnotationStyle(style) &&
    isOptional(scale, isScale) &&
    isText(color) &&
    isOptional(note, isText) &&
    isOptional(noteOffset, isPoint),
  'pdf-page': ({ assetId, pageNumber }) =>
    isText(assetId) && Number.isInteger(pageNumber) && Number(pageNumber) >= 1,
  image: ({ assetId }) => isText(assetId),
};

const BLOCK_CHECKS: Record<BlockData['kind'], (data: Fields) => boolean> = {
  markdown: ({ markdown }) => isText(markdown),
  graph: ({ graph }) =>
    isRecord(graph) &&
    isFlag(graph.directed) &&
    isGraphLayout(graph.layout) &&
    isListOf(graph.nodes, (node) => isRecord(node) && isText(node.id) && isText(node.label)) &&
    isListOf(
      graph.edges,
      (edge) =>
        isRecord(edge) && isText(edge.from) && isText(edge.to) && isOptional(edge.label, isText),
    ),
  plot: ({ plot }) =>
    isRecord(plot) &&
    isOptional(plot.xLabel, isText) &&
    isOptional(plot.yLabel, isText) &&
    isRange(plot.xRange) &&
    isOptional(plot.yRange, isRange) &&
    isListOf(
      plot.series,
      (series) => isRecord(series) && isText(series.label) && isListOf(series.points, isSample),
    ),
};

function isText(value: unknown): value is string {
  return typeof value === 'string';
}

function isFlag(value: unknown): boolean {
  return typeof value === 'boolean';
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isCoordinate(value: unknown): value is number {
  return isNumber(value) && Math.abs(value) <= MAX_COORDINATE;
}

function isLength(value: unknown): boolean {
  return isCoordinate(value) && value >= 0;
}

function isScale(value: unknown): boolean {
  return isCoordinate(value) && value > 0;
}

function isPoint(value: unknown): boolean {
  return isRecord(value) && isCoordinate(value.x) && isCoordinate(value.y);
}

function isRange(value: unknown): boolean {
  return isListOf(value, isNumber) && value.length === 2;
}

/** A point of a plot. Its y is null where the function has no value. */
function isSample(value: unknown): boolean {
  return Array.isArray(value) && isNumber(value[0]) && isOptional(value[1], isNumber);
}

function isRecord(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isListOf(value: unknown, check: (item: unknown) => boolean): value is unknown[] {
  return Array.isArray(value) && value.every(check);
}

function isOptional(value: unknown, check: (value: unknown) => boolean): boolean {
  return value === undefined || value === null || check(value);
}

/** Own keys only: "toString" is in every object. */
function isKeyOf<T extends object>(choices: T, value: unknown): value is keyof T {
  return typeof value === 'string' && Object.hasOwn(choices, value);
}

/** Takes an object instead of a list, so that the compiler notices a missing choice. */
function oneOf<T extends string>(choices: Record<T, true>) {
  return (value: unknown): value is T => isKeyOf(choices, value);
}
