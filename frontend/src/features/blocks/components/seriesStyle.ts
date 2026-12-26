const COLORS = ['--ink-blue', '--ink-orange', '--ink-green', '--ink-red', '--ink-ai'];

const DASHES = [undefined, '7 5', '2 5'];

export function seriesStyle(index: number): { color: string; dashes?: string } {
  return {
    color: `var(${COLORS[index % COLORS.length]})`,
    dashes: DASHES[Math.floor(index / COLORS.length) % DASHES.length],
  };
}
