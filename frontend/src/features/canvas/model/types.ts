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

export type Author = 'user' | 'ai';

export type InkColor = string;

interface ElementBase extends Rect {
  id: ElementId;
  author: Author;

  createdAt: number;

  locked?: boolean;

  groupId?: string;
}

export type InkTool = 'pen' | 'highlighter';

export interface StrokeElement extends ElementBase {
  type: 'stroke';
  tool: InkTool;
  color: InkColor;

  size: number;

  opacity?: number;

  points: number[];

  simulatePressure: boolean;

  sourceText?: string;
}

export interface TextElement extends ElementBase {
  type: 'text';

  text: string;
  fontSize: number;
  color: InkColor;
}

export interface GraphSpec {
  directed: boolean;
  nodes: Array<{ id: string; label: string }>;
  edges: Array<{ from: string; to: string; label?: string }>;
  layout: 'circle' | 'layered' | 'grid' | 'force';
}

export interface PlotSpec {
  xLabel?: string;
  yLabel?: string;
  xRange: [number, number];

  yRange?: [number, number];
  series: Array<{ label: string; points: Array<[number, number | null]> }>;
}

export interface SketchGridCell {
  row: number;
  col: number;
  text: string;
  color?: string;
}

export interface SketchGridItem {
  kind: 'grid';
  rows: number;
  cols: number;
  outerBorder?: boolean;
  cells?: SketchGridCell[];
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  color?: string;
}

export interface SketchLineItem {
  kind: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color?: string;
  dashed?: boolean;
  strokeWidth?: number;
  opacity?: number;
  tool?: InkTool;
}

export interface SketchArrowItem {
  kind: 'arrow';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label?: string;
  color?: string;
  dashed?: boolean;
  strokeWidth?: number;
  opacity?: number;
  tool?: InkTool;
}

export interface SketchRectItem {
  kind: 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
  label?: string;
  color?: string;
  dashed?: boolean;
  strokeWidth?: number;
  opacity?: number;
  tool?: InkTool;
}

export interface SketchCircleItem {
  kind: 'circle';
  cx: number;
  cy: number;
  rx: number;
  ry?: number;
  label?: string;
  color?: string;
  dashed?: boolean;
  strokeWidth?: number;
  opacity?: number;
  tool?: InkTool;
}

export interface SketchArcItem {
  kind: 'arc';
  cx: number;
  cy: number;
  r: number;
  startDeg: number;
  endDeg: number;
  label?: string;
  color?: string;
  dashed?: boolean;
  strokeWidth?: number;
  opacity?: number;
  tool?: InkTool;
}

export interface SketchPolygonItem {
  kind: 'polygon';
  points: Array<[number, number]>;
  closed?: boolean;
  label?: string;
  color?: string;
  dashed?: boolean;
  strokeWidth?: number;
  opacity?: number;
  tool?: InkTool;
}

export interface SketchTextItem {
  kind: 'text';
  x: number;
  y: number;
  text: string;
  color?: string;
  fontSize?: number;
  align?: 'left' | 'center' | 'right';
}

export type SketchItem =
  | SketchGridItem
  | SketchLineItem
  | SketchArrowItem
  | SketchRectItem
  | SketchCircleItem
  | SketchArcItem
  | SketchPolygonItem
  | SketchTextItem;

export interface SketchSpec {
  width: number;
  height: number;
  items: SketchItem[];
  coordinateSpace?: 'local' | 'image';
  image?: number;
}

export type BlockData =
  | { kind: 'markdown'; markdown: string; title?: string }
  | { kind: 'graph'; graph: GraphSpec; title?: string }
  | { kind: 'plot'; plot: PlotSpec; title?: string };

export interface BlockElement extends ElementBase {
  type: 'block';
  data: BlockData;

  scale?: number;
}

export type AnnotationStyle = 'circle' | 'underline' | 'arrow' | 'highlight' | 'check' | 'cross';

export interface AnnotationElement extends ElementBase {
  type: 'annotation';
  style: AnnotationStyle;
  color: InkColor;
  note?: string;
  noteOffset?: Point;

  scale?: number;
}

export interface PdfPageElement extends ElementBase {
  type: 'pdf-page';

  assetId: string;

  pageNumber: number;
}

export interface ImageElement extends ElementBase {
  type: 'image';
  assetId: string;
}

export type CanvasElement =
  StrokeElement | TextElement | BlockElement | AnnotationElement | PdfPageElement | ImageElement;

export type ElementType = CanvasElement['type'];

export type PaperStyle = 'blank' | 'dots' | 'grid' | 'lines';

export interface SceneData {
  version: 1;
  elements: Record<ElementId, CanvasElement>;

  order: ElementId[];
  paper: PaperStyle;
}

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export function createEmptyScene(paper: PaperStyle = 'dots'): SceneData {
  return { version: 1, elements: {}, order: [], paper };
}
