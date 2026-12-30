import type { RunContext } from '../context/buildRunContext';
import { resolveRegion } from '../context/resolveId';
import { isFrameRegion } from '../page/readPage';
import { NEW_SECTION, type Anchor, type CanvasProposal, type Placement } from '../protocol';
import { assertNever } from '@/shared/lib/assert';

type Known = Pick<RunContext, 'regions'>;

export function describeChange(proposal: CanvasProposal, context: Known): string {
  switch (proposal.kind) {
    case 'write': {
      const { style, markdown, anchor, placement } = proposal;
      const how = style === 'handwriting' ? 'by hand' : 'typed';
      return `wrote ${how}, ${describePlace(anchor, placement, context)}: "${oneLine(markdown)}"`;
    }
    case 'graph': {
      const { graph, anchor, placement } = proposal;
      const nodes = graph.nodes.map(({ label }) => label).join(', ');
      return `drew a graph with the nodes ${nodes}, ${describePlace(anchor, placement, context)}`;
    }
    case 'plot': {
      const { plot, anchor, placement } = proposal;
      const functions = plot.series.map(({ label }) => label).join(', ');
      return `plotted ${functions}, ${describePlace(anchor, placement, context)}`;
    }
    case 'sketch': {
      const { sketch, title, anchor, placement } = proposal;
      const [only] = sketch.items;
      const what =
        sketch.items.length === 1 && only?.kind === 'grid'
          ? `a ${only.rows}x${only.cols} grid`
          : title
            ? `a sketch ("${oneLine(title)}")`
            : 'a sketch';
      return `drew ${what}, ${describePlace(anchor, placement, context)}`;
    }
    case 'annotate':
      return `marked a spot${proposal.note ? `: "${oneLine(proposal.note)}"` : ''}`;
    case 'edit':
      return `changed a block to: "${oneLine(proposal.markdown)}"`;
    case 'erase':
      return `erased ${countItems(proposal.regionIds)}`;
    case 'replace':
      return `put a new version in the place of ${countItems(proposal.regionIds)}: "${oneLine(proposal.markdown)}"`;
    case 'document':
      return `made a new canvas called "${proposal.title}"`;
    case 'move': {
      const { regionIds, anchor, placement } = proposal;
      return `moved or resized ${countItems(regionIds)}, now ${describePlace(anchor, placement, context)}`;
    }
    default:
      return assertNever(proposal);
  }
}

function describePlace({ regionId }: Anchor, placement: Placement, { regions }: Known): string {
  if (regionId === NEW_SECTION) return 'in a new section below everything else';
  const region = resolveRegion(regionId, { regions });
  const target = region && isFrameRegion(region) ? 'the drawn frame' : 'what was there';
  switch (placement) {
    case 'inside':
      return region && isFrameRegion(region) ? 'inside the drawn frame' : 'inside the marked place';
    case 'overlay':
      return 'directly over what was there';
    case 'right':
    case 'left':
      return `to the ${placement} of ${target}, not in it`;
    case 'below':
    case 'above':
      return `${placement} ${target}, not in it`;
    case 'auto':
      return `next to ${target}, not in it`;
    default:
      return assertNever(placement);
  }
}

function countItems(ids: readonly string[]): string {
  return ids.length === 1 ? '1 item' : `${ids.length} items`;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
