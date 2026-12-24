/**
 * Canvas scene model: the single source of truth for what is drawn on a draft.
 *
 * Everything here is plain, JSON-serializable data (no classes, no DOM references),
 * so a scene can be persisted as-is, compared cheaply and undone via commands.
 *
 * Coordinate system: "world" units, equal to CSS pixels at zoom 1. +x is right, +y is down.
 * Every element stores the top-left of its bounding box (x, y) plus width/height; element-
 * specific geometry (stroke points, annotation offsets) is stored RELATIVE to (x, y), so
 * moving an element only touches x/y.
 */

export type ElementId = string;

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Point, Size {}

/** Who created an element. AI-authored content is rendered in the AI accent color. */
export type Author = 'user' | 'ai';

/**
 * A color is either a theme-aware palette key ("ink.default", "ink.blue", ...) that maps to a
 * CSS variable (--ink-default, --ink-blue, ...), or any literal CSS color. Prefer palette keys:
 * they keep dark-ink-on-dark-paper readable when the theme changes.
 */
export type InkColor = string;

interface ElementBase extends Rect {
  id: ElementId;
  author: Author;
  /** Epoch milliseconds. */
  createdAt: number;
  /** Locked elements (e.g. PDF pages) cannot be selected, moved or erased. */
  locked?: boolean;
  /** Shared by the parts of one result, such as the strokes the AI has written. Tapping one of them
   *  selects all of them. */
  groupId?: string;
}

export type InkTool = 'pen' | 'highlighter';

export interface StrokeElement extends ElementBase {
  type: 'stroke';
  tool: InkTool;
  color: InkColor;
  /** Base stroke diameter in world units. */
  size: number;
  /**
   * Flat list of samples: [x0, y0, p0, x1, y1, p1, ...]. x/y are relative to the element's
   * (x, y); p is pressure in 0..1. Flat arrays keep large drafts compact when serialized.
   */
  points: number[];
  /** True when the input device had no real pressure (mouse, finger), so it is simulated. */
  simulatePressure: boolean;
}

export interface TextElement extends ElementBase {
  type: 'text';
  /** Plain text typed by the user. Inline math between $...$ is rendered with KaTeX. */
  text: string;
  fontSize: number;
  color: InkColor;
}

/** A node-link diagram, e.g. a graph the AI redraws or derives (adjacency list -> picture). */
export interface GraphSpec {
  directed: boolean;
  nodes: Array<{ id: string; label: string }>;
  edges: Array<{ from: string; to: string; label?: string }>;
  layout: 'circle' | 'layered' | 'grid' | 'force';
}

/** A function plot. Points are pre-sampled by the backend; y = null marks a gap. */
export interface PlotSpec {
  xLabel?: string;
  yLabel?: string;
  xRange: [number, number];
  /** Omitted = fit to data. */
  yRange?: [number, number];
  series: Array<{ label: string; points: Array<[number, number | null]> }>;
}

export type BlockData =
  | { kind: 'markdown'; markdown: string; title?: string }
  | { kind: 'graph'; graph: GraphSpec; title?: string }
  | { kind: 'plot'; plot: PlotSpec; title?: string };

/**
 * A rich content block rendered as HTML on top of the ink (Markdown + KaTeX math + GFM tables,
 * a graph diagram, or a plot). This is how AI output appears on the canvas.
 * width is chosen at creation; height is measured from the rendered content.
 */
export interface BlockElement extends ElementBase {
  type: 'block';
  data: BlockData;
  /** How many times larger than usual it is shown, to fit the writing around it. 1 if missing. */
  scale?: number;
}

export type AnnotationStyle = 'circle' | 'underline' | 'arrow' | 'highlight' | 'check' | 'cross';

/**
 * A mark the AI draws ON existing content (circle a mistake, underline a step, tick a result).
 * (x, y, width, height) is the marked target area. An optional short note is shown next to it
 * at noteOffset (relative to x, y); arrows point from the note to the target.
 */
export interface AnnotationElement extends ElementBase {
  type: 'annotation';
  style: AnnotationStyle;
  color: InkColor;
  note?: string;
  noteOffset?: Point;
  /** How many times larger than usual the mark and its note are, to fit the writing. 1 if missing. */
  scale?: number;
}

/** One page of a PDF, laid out on the canvas so it can be inked over. Rendered lazily by pdf.js. */
export interface PdfPageElement extends ElementBase {
  type: 'pdf-page';
  /** The PDF file in the asset store. */
  assetId: string;
  /** 1-based page number. */
  pageNumber: number;
}

/** A pasted or inserted raster image (e.g. a screenshot of a problem statement). */
export interface ImageElement extends ElementBase {
  type: 'image';
  assetId: string;
}

export type CanvasElement =
  StrokeElement | TextElement | BlockElement | AnnotationElement | PdfPageElement | ImageElement;

export type ElementType = CanvasElement['type'];

/** Background pattern of the paper. */
export type PaperStyle = 'blank' | 'dots' | 'grid' | 'lines';

/**
 * The persisted, undoable content of a draft. Camera position and selection are deliberately
 * NOT part of it: they are view state and must not create undo steps.
 */
export interface SceneData {
  version: 1;
  elements: Record<ElementId, CanvasElement>;
  /** Paint order, back to front. Every id in `order` exists in `elements` and vice versa. */
  order: ElementId[];
  paper: PaperStyle;
}

/**
 * Maps world to screen: screen = (world - {x, y}) * zoom.
 * (x, y) is the world point shown at the top-left corner of the viewport.
 */
export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export function createEmptyScene(paper: PaperStyle = 'dots'): SceneData {
  return { version: 1, elements: {}, order: [], paper };
}
