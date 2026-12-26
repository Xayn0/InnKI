import type { CSSProperties } from 'react';
import type { BlockData } from '@/features/canvas/model/types';
import { assertNever } from '@/shared/lib/assert';
import { cn } from '@/shared/lib/cn';
import { GraphDiagram } from './GraphDiagram';
import { LabelText } from './LabelText';
import { Markdown } from './Markdown';
import { PlotChart } from './PlotChart';

export const FRAME_WIDTH = 2 * (14 + 1.5);

const MIN_SCALE = 0.3;

interface BlockFrameProps {
  data: BlockData;
  width: number;

  ghost?: boolean;

  style?: CSSProperties;
}

export function BlockFrame({ data, width, ghost = false, style }: BlockFrameProps) {
  return (
    <div
      style={{ width, ...style }}
      className={cn(
        'rounded-lg border-[1.5px] bg-paper px-3.5 py-2.5 text-lg text-fg',

        ghost
          ? 'border-dashed border-ai bg-linear-to-r from-ai-soft to-ai-soft'
          : 'border-transparent',
      )}
    >
      {data.title && (
        <div className="mb-2 text-base leading-snug font-semibold text-ai">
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
