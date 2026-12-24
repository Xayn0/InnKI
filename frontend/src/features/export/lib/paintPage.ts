/**
 * Draws elements onto a PDF page: pictures and typed content as images, ink and marks as vector paths
 * in the same order as on the canvas.
 */
import {
  appendBezierCurve,
  clip,
  closePath,
  concatTransformationMatrix,
  drawObject,
  endPath,
  fill,
  LineCapStyle,
  LineJoinStyle,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setFillingColor,
  setGraphicsState,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingColor,
  stroke,
  type PDFImage,
  type PDFName,
  type PDFOperator,
  type PDFPage,
} from '@cantoo/pdf-lib';
import {
  markShapes,
  type CanvasElement,
  type ElementId,
  type MarkShape,
  type PathStep,
  type Point,
  type Rect,
} from '@/features/canvas';
import type { Matrix } from '../model/matrix';
import { createColorReader, type Rgba } from './cssColor';

export interface PageImage {
  image: PDFImage;
  /** Where it goes, in world units. */
  area: Rect;
}

export interface PageContent {
  /** From world coordinates to those of the PDF page. */
  matrix: Matrix;
  /** In paint order. */
  elements: readonly CanvasElement[];
  /** The elements that end at the edges of `window`, because they go on beyond the page. */
  cut?: { ids: readonly ElementId[]; window: Rect };
}

/** The pictures of a document: images, and typed content as pictures of it. */
export type ImageSource = (element: CanvasElement) => Promise<PageImage | null>;

export type PagePainter = (page: PDFPage, content: PageContent) => Promise<void>;

const BATCH = 1000;

export function createPagePainter(imageOf: ImageSource): PagePainter {
  const readColor = createColorReader();

  return async (page, { matrix, elements, cut }) => {
    const cutIds = new Set(cut?.ids);
    const inWindow = (id: ElementId, operators: PDFOperator[]) => {
      if (!cut || !cutIds.has(id)) return operators;
      const { x, y, width, height } = cut.window;
      return isolated([rectangle(x, y, width, height), clip(), endPath(), ...operators]);
    };
    const states = new Map<number, PDFName>();
    const opacity = (alpha: number) => {
      let name = states.get(alpha);
      if (!name) {
        const state = page.doc.context.obj({ Type: 'ExtGState', ca: alpha, CA: alpha });
        name = page.node.newExtGState('GS', state);
        states.set(alpha, name);
      }
      return setGraphicsState(name);
    };

    // A long stroke is thousands of operators, too many to hand over in one call.
    const write = (operators: PDFOperator[]) => {
      for (let start = 0; start < operators.length; start += BATCH) {
        page.pushOperators(...operators.slice(start, start + BATCH));
      }
    };
    write([pushGraphicsState(), concatTransformationMatrix(...matrix)]);
    // As on the canvas: pictures lie below typed content.
    const layered = [
      ...elements.filter(({ type }) => type === 'image'),
      ...elements.filter(({ type }) => type !== 'image'),
    ];
    for (const element of layered) {
      const picture = await imageOf(element);
      if (!picture) continue;
      const { x, y, width, height } = picture.area;
      const name = page.node.newXObject('Im', picture.image.ref);
      // An image is drawn into a square that grows upwards, so it is turned over.
      const place = concatTransformationMatrix(width, 0, 0, -height, x, y + height);
      write(inWindow(element.id, isolated([place, drawObject(name)])));
    }
    for (const shape of markShapes(elements)) {
      const color = readColor(shape.color);
      const alpha = round(color.alpha * shape.opacity);
      const painted = isolated([opacity(alpha), ...paintShape(shape, color)]);
      write(inWindow(shape.elementId, painted));
    }
    write([popGraphicsState()]);
  };
}

function isolated(operators: PDFOperator[]): PDFOperator[] {
  return [pushGraphicsState(), ...operators, popGraphicsState()];
}

function paintShape({ steps, lineWidth }: MarkShape, { red, green, blue }: Rgba): PDFOperator[] {
  const color = rgb(red, green, blue);
  if (lineWidth === undefined) return [setFillingColor(color), ...pathOperators(steps), fill()];
  return [
    setStrokingColor(color),
    setLineWidth(round(lineWidth)),
    setLineCap(LineCapStyle.Round),
    setLineJoin(LineJoinStyle.Round),
    ...pathOperators(steps),
    stroke(),
  ];
}

/** PDF has only cubic curves. A quadratic one is the cubic with control points two thirds up. */
function pathOperators(steps: readonly PathStep[]): PDFOperator[] {
  let from: Point = { x: 0, y: 0 };
  return steps.map((step) => {
    if (step.kind === 'close') return closePath();
    const start = from;
    const { to } = step;
    from = to;
    if (step.kind !== 'quadratic') {
      return (step.kind === 'move' ? moveTo : lineTo)(round(to.x), round(to.y));
    }
    const { control } = step;
    const toward = (end: Point) => ({
      x: round(end.x + (2 / 3) * (control.x - end.x)),
      y: round(end.y + (2 / 3) * (control.y - end.y)),
    });
    const [first, second] = [toward(start), toward(to)];
    return appendBezierCurve(first.x, first.y, second.x, second.y, round(to.x), round(to.y));
  });
}

/** A hundredth of a unit is far finer than any printer, and keeps the file small. */
function round(value: number): number {
  return Math.round(value * 100) / 100;
}
