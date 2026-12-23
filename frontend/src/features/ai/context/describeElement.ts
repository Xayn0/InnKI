/** The source text of an element for the AI, which sees blocks only as labeled boxes. */
import type { BlockData, CanvasElement, GraphSpec, PlotSpec } from '@/features/canvas/model/types';
import { assertNever } from '@/shared/lib/assert';
import { truncate } from '@/shared/lib/truncate';
import { LIMITS } from '../protocol';

/** Undefined when there is no text and the AI has to look at the image. */
export function describeElement(element: CanvasElement): string | undefined {
  switch (element.type) {
    case 'block':
      return describeBlock(element.data);
    case 'text':
      return truncate(element.text, LIMITS.regionText);
    case 'annotation':
      return element.note ? `${element.style}: ${element.note}` : element.style;
    case 'stroke':
    case 'image':
    case 'pdf-page':
      return undefined;
    default:
      return assertNever(element);
  }
}

export function describeBlock(data: BlockData): string {
  return truncate(sourceOf(data), LIMITS.regionText);
}

function sourceOf(data: BlockData): string {
  switch (data.kind) {
    case 'markdown':
      return data.markdown;
    case 'graph':
      return describeGraph(data.graph);
    case 'plot':
      return describePlot(data.plot);
    default:
      return assertNever(data);
  }
}

function describeGraph({ directed, nodes, edges }: GraphSpec): string {
  const names = nodes.map(({ id, label }) => (label === id ? id : `${id} ("${label}")`));
  const arrow = directed ? '->' : '--';
  const connections = edges.map(
    ({ from, to, label }) => `${from} ${arrow} ${to}${label ? ` (${label})` : ''}`,
  );
  return [
    `Drawing of ${directed ? 'a directed' : 'an undirected'} graph.`,
    `Nodes: ${names.join(', ')}.`,
    `Edges: ${connections.join(', ') || 'none'}.`,
  ].join('\n');
}

function describePlot({ xRange, series }: PlotSpec): string {
  const functions = series.map(({ label }) => label).join(', ');
  return `Plot of ${functions} for x from ${xRange[0]} to ${xRange[1]}.`;
}
