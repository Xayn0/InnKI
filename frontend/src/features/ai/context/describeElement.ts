import { blockSource } from '@/features/blocks';
import type { BlockData, CanvasElement, PlotSpec } from '@/features/canvas/model/types';
import { assertNever } from '@/shared/lib/assert';
import { truncate } from '@/shared/lib/truncate';
import { LIMITS } from '../protocol';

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
  const body = data.kind === 'plot' ? describePlotRich(data.plot) : blockSource(data);
  const full = data.title ? `${data.title}\n${body}` : body;
  return truncate(full, LIMITS.regionText);
}

function describePlotRich(plot: PlotSpec): string {
  const parts = [blockSource({ kind: 'plot', plot })];
  if (plot.yRange) parts.push(`y from ${plot.yRange[0]} to ${plot.yRange[1]}.`);
  if (plot.xLabel) parts.push(`x-axis: ${plot.xLabel}.`);
  if (plot.yLabel) parts.push(`y-axis: ${plot.yLabel}.`);
  return parts.join(' ');
}
