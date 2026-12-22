import type { GraphLayout } from './types';

const GAP = 52;

/** Nodes clockwise on a circle, starting at the top. No edge can pass through a third node. */
export const circleLayout: GraphLayout = ({ nodes }) => {
  if (nodes.length <= 1) return nodes.map(() => ({ x: 0, y: 0 }));

  const step = (2 * Math.PI) / nodes.length;
  const spacing = Math.max(...nodes.map((node) => node.width)) + GAP;
  // The chord between two neighbors on the circle must be at least `spacing` long.
  const radius = Math.max(spacing / 2 / Math.sin(step / 2), 62);
  // Two nodes read better side by side than stacked.
  const start = nodes.length === 2 ? Math.PI : -Math.PI / 2;
  return nodes.map((_, index) => ({
    x: radius * Math.cos(start + index * step),
    y: radius * Math.sin(start + index * step),
  }));
};
