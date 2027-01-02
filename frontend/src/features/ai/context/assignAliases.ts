import { inReadingOrder } from '@/features/canvas';
import type { ContextRegionKind } from '../protocol';
import type { CanvasRegion } from './findRegions';

export interface AliasedRegions {
  regions: CanvasRegion[];
  aliasOf: ReadonlyMap<CanvasRegion, string>;
}

const PREFIX_BY_KIND: Record<ContextRegionKind, string> = {
  frame: 'frame',
  divider: 'div',
  ink: 'ink',
  ai: 'ai',
  block: 'blk',
  text: 'txt',
  image: 'img',
  'pdf-page': 'pdf',
  annotation: 'ann',
};

export function prefixForRegion(region: Pick<CanvasRegion, 'kind' | 'proposalId'>): string {
  if (region.proposalId !== undefined) return 'pending';
  return PREFIX_BY_KIND[region.kind];
}

export function assignAliases(regions: readonly CanvasRegion[]): AliasedRegions {
  const ordered = inReadingOrder(regions);
  const counts = new Map<string, number>();
  const aliasOf = new Map<CanvasRegion, string>();

  for (const region of ordered) {
    const prefix = prefixForRegion(region);
    const next = (counts.get(prefix) ?? 0) + 1;
    counts.set(prefix, next);
    aliasOf.set(region, `${prefix}-${next}`);
  }

  return {
    regions: regions.map((region) => ({
      ...region,
      id: aliasOf.get(region) ?? region.id,
    })),
    aliasOf,
  };
}
