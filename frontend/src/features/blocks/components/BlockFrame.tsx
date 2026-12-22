/**
 * The look of a block: frame, title and content. `BlockView` shows it on the canvas and
 * `measureBlock` renders it offscreen, so both always agree on the size.
 */
import type { CSSProperties } from 'react';
import type { BlockData } from '@/features/canvas/model/types';
import { assertNever } from '@/shared/lib/assert';
import { cn } from '@/shared/lib/cn';
import { GraphDiagram } from './GraphDiagram';
import { LabelText } from './LabelText';
import { Markdown } from './Markdown';
import { PlotChart } from './PlotChart';

/** Horizontal space taken by padding and border (px-3.5 and 1.5px on both sides). */
export const FRAME_WIDTH = 2 * (14 + 1.5);

/** Blocks cannot scroll on the canvas, so they shrink further than text in the chat. */
const MIN_SCALE = 0.3;

interface BlockFrameProps {
  data: BlockData;
  width: number;
  /** A pending proposal: violet and dashed. It keeps full contrast, because it has to be read. */
  ghost?: boolean;
  /** Overrides the fixed width while measuring. */
  style?: CSSProperties;
}

export function BlockFrame({ data, width, ghost = false, style }: BlockFrameProps) {
  return (
    <div
      style={{ width, ...style }}
      className={cn(
        'rounded-lg border-[1.5px] bg-paper px-3.5 py-2.5 text-base text-fg',
        ghost ? 'border-dashed border-ai bg-linear-to-r from-ai-soft to-ai-soft' : 'border-border',
      )}
    >
      {data.title && (
        <div className="mb-1.5 text-[13px] leading-snug font-medium text-ai">
          <LabelText>{data.title}</LabelText>
        </div>
      )}
      <BlockContent data={data} width={width - FRAME_WIDTH} />
    </div>
  );
}

function BlockContent({ data, width }: { data: BlockData; width: number }) {
  switch (data.kind) {
    case 'markdown':
      return <Markdown minScale={MIN_SCALE}>{data.markdown}</Markdown>;
    case 'graph':
      return <GraphDiagram graph={data.graph} />;
    case 'plot':
      return <PlotChart plot={data.plot} width={width} />;
    default:
      return assertNever(data);
  }
}
