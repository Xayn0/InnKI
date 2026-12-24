import { memo } from 'react';
import type { BlockElement } from '@/features/canvas/model/types';
import { BlockFrame } from './BlockFrame';

export interface BlockViewProps {
  element: BlockElement;
  /** Render as a pending AI proposal (dashed violet outline). */
  ghost?: boolean;
}

/**
 * A block in world units. The canvas positions and zooms it. It is laid out at the usual size and
 * enlarged as a whole, so its lines break where they did when it was measured.
 * Memoized because rendering math is expensive and elements are immutable.
 */
export const BlockView = memo(function BlockView({ element, ghost }: BlockViewProps) {
  const { data, width } = element;
  const scale = element.scale ?? 1;
  const enlarged = { transform: `scale(${scale})`, transformOrigin: 'top left' };
  return (
    <BlockFrame
      data={data}
      width={width / scale}
      ghost={ghost}
      style={scale === 1 ? undefined : enlarged}
    />
  );
});
