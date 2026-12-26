import { memo } from 'react';
import type { BlockElement } from '@/features/canvas/model/types';
import { BlockFrame } from './BlockFrame';

export interface BlockViewProps {
  element: BlockElement;

  ghost?: boolean;
}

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
