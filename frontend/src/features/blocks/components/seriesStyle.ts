/** Ink colors in an order whose neighbors stay apart for color-blind readers. */
const COLORS = ['--ink-blue', '--ink-orange', '--ink-green', '--ink-red', '--ink-ai'];

/** Beyond the first color round, dashes keep the lines apart. */
const DASHES = [undefined, '7 5', '2 5'];

export function seriesStyle(index: number): { color: string; dashes?: string } {
  return {
    color: `var(${COLORS[index % COLORS.length]})`,
    dashes: DASHES[Math.floor(index / COLORS.length) % DASHES.length],
  };
}
