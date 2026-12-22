import { memo } from 'react';
import type { BlockElement } from '@/features/canvas/model/types';
import { BlockFrame } from './BlockFrame';

export interface BlockViewProps {
  element: BlockElement;
  /** Render as a pending AI proposal (dashed violet outline). */
  ghost?: boolean;
}

/**
 * A block at its natural size in world units. The canvas positions and zooms it.
 * Memoized because rendering math is expensive and elements are immutable.
 */
export const BlockView = memo(function BlockView({ element, ghost }: BlockViewProps) {
  return <BlockFrame data={element.data} width={element.width} ghost={ghost} />;
});
