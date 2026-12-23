/** What a block says, as plain text: for the AI, and for downloads that are read without InnKI. */
import type { BlockData, GraphSpec, PlotSpec } from '@/features/canvas/model/types';
import { assertNever } from '@/shared/lib/assert';

export function blockSource(data: BlockData): string {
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
