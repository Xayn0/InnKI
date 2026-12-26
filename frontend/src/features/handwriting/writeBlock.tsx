import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { BlockView, loadRichText, Markdown } from '@/features/blocks';
import { rectUnion } from '@/features/canvas/model/geometry';
import type {
  BlockData,
  GraphSpec,
  PlotSpec,
  Size,
  StrokeElement,
} from '@/features/canvas/model/types';
import { assertNever } from '@/shared/lib/assert';
import { nextTask } from '@/shared/lib/nextTask';
import { drawDiagram } from './drawing/drawDiagram';
import { drawPlot } from './drawing/drawPlot';
import { readDiagram, type Diagram } from './drawing/readDiagram';
import type { Handwriting, HandwritingStyle } from './index';
import { EMPTY_BOX, type Box } from './layout/box';
import { LINE_GAP, lineGapFor, stack } from './layout/paragraph';
import { joinPieces } from './layout/pieces';
import { Hand } from './pen/Hand';
import { toStrokes } from './pen/toStrokes';
import { writeInline, type Writing } from './prose/writeInline';
import { writeProse, writeTitle } from './prose/writeProse';

const TITLE_GAP = 0.7;

const MEASURE_REF = 20;

export async function writeBlock(
  data: BlockData,
  style: HandwritingStyle,
  maxWidth: number,
): Promise<Handwriting> {
  await loadRichText();
  const { letterHeight: size, lineDistance, slant } = style;
  const hand = new Hand(JSON.stringify(data), slant);
  const lineGap = lineDistance === undefined ? LINE_GAP : lineGapFor(lineDistance);
  const writing: Writing = { size, maxWidth, lineGap, hand };
  const { lines } = writeWithTitle(data, writing);

  await nextTask();
  return toHandwriting(toStrokes(lines, style, hand));
}

export async function measureBlock(
  data: BlockData,
  style: Pick<HandwritingStyle, 'slant' | 'lineDistance'>,
  lineEms: readonly number[],
): Promise<Size[]> {
  await loadRichText();
  const seed = JSON.stringify(data);
  const lineGap = style.lineDistance === undefined ? LINE_GAP : lineGapFor(style.lineDistance);
  const build = (measureContent: (writing: Writing) => Box, titleRoot: Element | null) =>
    lineEms.map((em) => {
      const writing: Writing = {
        size: MEASURE_REF,
        maxWidth: em * MEASURE_REF,
        lineGap,
        hand: new Hand(seed, style.slant),
      };
      const content = measureContent(writing);
      const box = titleRoot
        ? stack(
            [writeTitle(titleRoot.childNodes, 1, writing), content],
            () => TITLE_GAP * MEASURE_REF,
          )
        : content;
      const extent = boxExtent(box);
      return { width: extent.width / MEASURE_REF, height: extent.height / MEASURE_REF };
    });

  const withContent = (titleRoot: Element | null): Size[] => {
    switch (data.kind) {
      case 'markdown':
        return render(<Markdown>{data.markdown}</Markdown>, (root) =>
          build((writing) => writeProse(root, writing), titleRoot),
        );
      case 'graph': {
        const diagram = renderGraph(data.graph);
        return build(
          ({ size, maxWidth, hand }) =>
            diagram ? drawDiagram(diagram, size, maxWidth, hand) : EMPTY_BOX,
          titleRoot,
        );
      }
      case 'plot':
        return build((writing) => writePlot(data.plot, writing), titleRoot);
      default:
        return assertNever(data);
    }
  };

  return data.title ? render(label(data.title), withContent) : withContent(null);
}

function writeWithTitle(data: BlockData, writing: Writing): Box {
  if (!data.title) return writeContent(data, writing);
  const title = render(label(data.title), (root) => writeTitle(root.childNodes, 1, writing));
  return stack([title, writeContent(data, writing)], () => TITLE_GAP * writing.size);
}

function writeContent(data: BlockData, writing: Writing): Box {
  switch (data.kind) {
    case 'markdown':
      return render(<Markdown>{data.markdown}</Markdown>, (root) => writeProse(root, writing));
    case 'graph':
      return writeGraph(data.graph, writing);
    case 'plot':
      return writePlot(data.plot, writing);
    default:
      return assertNever(data);
  }
}

function renderGraph(graph: GraphSpec): Diagram | null {
  const block = { id: '', author: 'ai', createdAt: 0, x: 0, y: 0, width: 0, height: 0 } as const;
  const view = <BlockView element={{ ...block, type: 'block', data: { kind: 'graph', graph } }} />;
  return render(view, (root) => {
    const svg = root.querySelector('svg');
    return svg ? readDiagram(svg) : null;
  });
}

function writeGraph(graph: GraphSpec, { size, maxWidth, hand }: Writing): Box {
  const diagram = renderGraph(graph);
  return diagram ? drawDiagram(diagram, size, maxWidth, hand) : EMPTY_BOX;
}

function writePlot(plot: PlotSpec, writing: Writing): Box {
  const labels = plot.series.length > 1 ? plot.series.map(({ label }) => label) : [];
  const names = labels.map((text) =>
    render(label(text), (root) => joinPieces(writeInline(root.childNodes, writing))),
  );
  return drawPlot(plot, names, writing.size, writing.maxWidth, writing.hand);
}

function label(text: string): ReactNode {
  return text.includes('$') ? <Markdown>{text}</Markdown> : text;
}

function render<T>(node: ReactNode, read: (root: Element) => T): T {
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    flushSync(() => root.render(node));
    return read(container);
  } finally {
    root.unmount();
  }
}

function boxExtent(box: Box): Size {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const line of box.lines) {
    for (const { x, y } of line.points) {
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (!Number.isFinite(left)) return { width: 0, height: 0 };
  return { width: right - left, height: bottom - top };
}

function toHandwriting(strokes: StrokeElement[]): Handwriting {
  const bounds = rectUnion(strokes) ?? { x: 0, y: 0, width: 0, height: 0 };
  return {
    strokes: strokes.map((stroke) => ({
      ...stroke,
      x: stroke.x - bounds.x,
      y: stroke.y - bounds.y,
    })),
    size: { width: bounds.width, height: bounds.height },
  };
}
