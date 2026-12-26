import type { InkColor } from '../model/types';

export type ColorResolver = (color: InkColor) => string;

const PALETTE_PREFIX = 'ink.';
const DEFAULT_INK_VARIABLE = '--ink-default';

const INK_ON_WHITE: Record<string, string> = {
  '--ink-default': '#1f1f1f',
  '--ink-blue': '#1f5fbf',
  '--ink-red': '#d1352b',
  '--ink-green': '#1b8a4b',
  '--ink-orange': '#c2640a',
  '--ink-ai': '#0e7c86',
  '--ink-highlight-yellow': 'rgb(255 214 10 / 0.38)',
  '--ink-highlight-green': 'rgb(52 199 89 / 0.3)',
  '--ink-highlight-pink': 'rgb(255 45 146 / 0.25)',
};

export const inkOnWhite: ColorResolver = (color) => {
  const variable = inkVariable(color);
  if (!variable) return color;
  return INK_ON_WHITE[variable] ?? inkOnWhite('ink.default');
};

export function inkCssColor(color: InkColor, onPage = false): string {
  const variable = inkVariable(color);
  if (onPage || !variable) return inkOnWhite(color);
  return `var(${variable}, var(${DEFAULT_INK_VARIABLE}))`;
}

export class ThemeColors {
  private readonly cache = new Map<string, string>();
  private readonly observer: MutationObserver;

  constructor(onChange: () => void) {
    this.observer = new MutationObserver(() => {
      this.cache.clear();
      onChange();
    });
    this.observer.observe(document.documentElement, { attributeFilter: ['class', 'style'] });
  }

  readonly resolve: ColorResolver = (color) => {
    const variable = inkVariable(color);
    if (!variable) return color;
    return this.token(variable) || this.token(DEFAULT_INK_VARIABLE);
  };

  token(variable: string): string {
    const cached = this.cache.get(variable);
    if (cached !== undefined) return cached;
    const value = getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
    this.cache.set(variable, value);
    return value;
  }

  dispose(): void {
    this.observer.disconnect();
  }
}

function inkVariable(color: InkColor): string | null {
  return color.startsWith(PALETTE_PREFIX) ? `--ink-${color.slice(PALETTE_PREFIX.length)}` : null;
}
