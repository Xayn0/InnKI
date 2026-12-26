import type { GraphLayout } from './types';

const GAP = 52;

export const circleLayout: GraphLayout = ({ nodes }) => {
  if (nodes.length <= 1) return nodes.map(() => ({ x: 0, y: 0 }));

  const step = (2 * Math.PI) / nodes.length;
  const spacing = Math.max(...nodes.map((node) => node.width)) + GAP;

  const radius = Math.max(spacing / 2 / Math.sin(step / 2), 62);

  const start = nodes.length === 2 ? Math.PI : -Math.PI / 2;
  return nodes.map((_, index) => ({
    x: radius * Math.cos(start + index * step),
    y: radius * Math.sin(start + index * step),
  }));
};
