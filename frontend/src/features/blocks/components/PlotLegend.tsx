import { LabelText } from './LabelText';
import { seriesStyle } from './seriesStyle';

export function PlotLegend({ labels }: { labels: readonly string[] }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
      {labels.map((label, index) => {
        const { color, dashes } = seriesStyle(index);
        return (
          <li key={index} className="flex items-center gap-1.5">
            <svg aria-hidden width={20} height={4} className="shrink-0">
              <line
                x1={1}
                x2={19}
                y1={2}
                y2={2}
                stroke={color}
                strokeWidth={3}
                strokeDasharray={dashes}
              />
            </svg>
            <LabelText>{label}</LabelText>
          </li>
        );
      })}
    </ul>
  );
}
