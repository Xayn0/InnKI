import { useId } from 'react';
import type { PlotSpec } from '@/features/canvas/model/types';
import { drawPlot, TICK_FONT_SIZE, type PlotDrawing } from '../plot/drawPlot';
import { PlotLegend } from './PlotLegend';
import { seriesStyle } from './seriesStyle';

/** Line plot of pre-sampled functions. `width` is the space available, in world units. */
export function PlotChart({ plot, width }: { plot: PlotSpec; width: number }) {
  const clipId = useId();
  const drawing = drawPlot(plot, width);
  const { area, curves } = drawing;
  const labels = curves.map((curve) => curve.label);
  return (
    <figure>
      <svg
        role="img"
        aria-label={`Plot of ${labels.join(', ')}`}
        width={drawing.width}
        height={drawing.height}
        className="block"
      >
        <clipPath id={clipId}>
          <rect {...area} />
        </clipPath>
        <Axes drawing={drawing} />
        <g clipPath={`url(#${clipId})`} strokeLinejoin="round" strokeLinecap="round">
          {curves.map(({ path, dots }, index) => {
            const { color, dashes } = seriesStyle(index);
            return (
              <g key={index}>
                <path
                  d={path}
                  fill="none"
                  stroke={color}
                  strokeWidth={2.25}
                  strokeDasharray={dashes}
                />
                {dots.map((dot) => (
                  <circle key={dot.x} cx={dot.x} cy={dot.y} r={3} fill={color} />
                ))}
              </g>
            );
          })}
        </g>
        <AxisNames drawing={drawing} x={plot.xLabel} y={plot.yLabel} />
      </svg>
      {labels.length > 1 && <PlotLegend labels={labels} />}
    </figure>
  );
}

function Axes({ drawing: { area, xTicks, yTicks, origin } }: { drawing: PlotDrawing }) {
  const right = area.x + area.width;
  const bottom = area.y + area.height;
  return (
    <g fontSize={TICK_FONT_SIZE} className="fill-fg-muted">
      <g className="stroke-border">
        {xTicks.map(({ at }) => (
          <line key={at} x1={at} x2={at} y1={area.y} y2={bottom} />
        ))}
        {yTicks.map(({ at }) => (
          <line key={at} x1={area.x} x2={right} y1={at} y2={at} />
        ))}
      </g>
      <g className="stroke-fg-muted">
        {origin.x !== undefined && <line x1={origin.x} x2={origin.x} y1={area.y} y2={bottom} />}
        {origin.y !== undefined && <line x1={area.x} x2={right} y1={origin.y} y2={origin.y} />}
      </g>
      {xTicks.map(({ at, text }) => (
        <text key={at} x={at} y={bottom + 16} textAnchor="middle">
          {text}
        </text>
      ))}
      {yTicks.map(({ at, text }) => (
        <text key={at} x={area.x - 6} y={at} textAnchor="end" dominantBaseline="central">
          {text}
        </text>
      ))}
    </g>
  );
}

/** Inside the plot at the end of each axis, as in a textbook. Drawn last to stay readable. */
function AxisNames({ drawing, x, y }: { drawing: PlotDrawing; x?: string; y?: string }) {
  const { area, origin } = drawing;
  const right = area.x + area.width;
  const bottom = area.y + area.height;
  return (
    <g
      fontSize={TICK_FONT_SIZE}
      strokeWidth={4}
      paintOrder="stroke"
      className="fill-fg stroke-paper italic"
    >
      <text x={right - 3} y={(origin.y ?? bottom) - 7} textAnchor="end">
        {x}
      </text>
      <text x={(origin.x ?? area.x) + 7} y={area.y + 10}>
        {y}
      </text>
    </g>
  );
}
