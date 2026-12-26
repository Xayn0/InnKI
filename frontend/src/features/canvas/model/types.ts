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

  points: number[];

  simulatePressure: boolean;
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
