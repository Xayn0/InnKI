import type { PDFImage, PDFName, PDFPage } from '@cantoo/pdf-lib';
import {
  markShapes,
  marksInPaintOrder,
  type CanvasElement,
  type ElementId,
  type MarkShape,
  type PathStep,
  type Point,
  type Rect,
} from '@/features/canvas';
import { nextTask } from '@/shared/lib/nextTask';
import type { Matrix } from '../model/matrix';
import { createColorReader, type Rgba } from './cssColor';

export interface PageImage {
  image: PDFImage;

  area: Rect;
}

export interface PageContent {
  matrix: Matrix;

  elements: readonly CanvasElement[];

  cut?: { ids: readonly ElementId[]; window: Rect };
}

export type ImageSource = (element: CanvasElement) => Promise<PageImage | null>;

export type PagePainter = (page: PDFPage, content: PageContent) => Promise<void>;

const SLICE_MS = 30;

export function createPagePainter(imageOf: ImageSource): PagePainter {
  const readColor = createColorReader();

  return async (page, { matrix, elements, cut }) => {
    const cutIds = new Set(cut?.ids);
    const commands = [`q ${matrix.map((value) => value.toFixed(8)).join(' ')} cm`];
    const draw = (id: ElementId, command: string) => {
      if (!cut || !cutIds.has(id)) {
        commands.push(`q ${command} Q`);
        return;
      }
      const { x, y, width, height } = cut.window;
      commands.push(`q ${numbers(x, y, width, height)} re W n ${command} Q`);
    };
    const states = new Map<number, PDFName>();
    const opacity = (alpha: number) => {
      let name = states.get(alpha);
      if (!name) {
        const state = page.doc.context.obj({ Type: 'ExtGState', ca: alpha, CA: alpha });
        name = page.node.newExtGState('GS', state);
        states.set(alpha, name);
      }
      return `${name.asString()} gs`;
    };

    const layered = [
      ...elements.filter(({ type }) => type === 'image'),
      ...elements.filter(({ type }) => type !== 'image'),
    ];
    for (const element of layered) {
      const picture = await imageOf(element);
      if (!picture) continue;
      const { x, y, width, height } = picture.area;
      const name = page.node.newXObject('Im', picture.image.ref);

      draw(element.id, `${numbers(width, 0, 0, -height, x, y + height)} cm ${name.asString()} Do`);
    }

    let sliceEnd = performance.now() + SLICE_MS;
    for (const mark of marksInPaintOrder(elements)) {
      for (const shape of markShapes(mark)) {
        const color = readColor(shape.color);
        const alpha = Number((color.alpha * shape.opacity).toFixed(3));
        draw(mark.id, `${opacity(alpha)} ${paintShape(shape, color)}`);
      }
      if (performance.now() < sliceEnd) continue;
      await nextTask();
      sliceEnd = performance.now() + SLICE_MS;
    }
    commands.push('Q');
    await appendContent(page, commands.join('\n'));
  };
}

async function appendContent(page: PDFPage, commands: string): Promise<void> {
  const compressed = new Blob([commands]).stream().pipeThrough(new CompressionStream('deflate'));
  const bytes = new Uint8Array(await new Response(compressed).arrayBuffer());
  const { context } = page.doc;
  page.node.normalize();
  page.node.addContentStream(context.register(context.stream(bytes, { Filter: 'FlateDecode' })));
}

function paintShape({ steps, lineWidth }: MarkShape, { red, green, blue }: Rgba): string {
  const color = numbers(red, green, blue);
  if (lineWidth === undefined) return `${color} rg ${path(steps)} f`;

  return `${color} RG ${numbers(lineWidth)} w 1 J 1 j ${path(steps)} S`;
}

function path(steps: readonly PathStep[]): string {
  let from: Point = { x: 0, y: 0 };
  return steps
    .map((step) => {
      if (step.kind === 'close') return 'h';
      const start = from;
      const { to } = step;
      from = to;
      const end = numbers(to.x, to.y);
      if (step.kind !== 'quadratic') return `${end} ${step.kind === 'move' ? 'm' : 'l'}`;
      const { control } = step;
      const toward = ({ x, y }: Point) =>
        numbers(x + (2 / 3) * (control.x - x), y + (2 / 3) * (control.y - y));
      return `${toward(start)} ${toward(to)} ${end} c`;
    })
    .join(' ');
}

function numbers(...values: number[]): string {
  return values.map((value) => Math.round(value * 100) / 100).join(' ');
}
