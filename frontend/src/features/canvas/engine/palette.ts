/**
 * Turns ink colors into concrete CSS colors. Palette keys ("ink.blue") map to the CSS variables
 * in styles/globals.css (--ink-blue); any other value already is a CSS color.
 */
import type { InkColor } from '../model/types';

export type ColorResolver = (color: InkColor) => string;

const PALETTE_PREFIX = 'ink.';
const DEFAULT_INK_VARIABLE = '--ink-default';

/**
 * Dark ink for white surfaces: PDF pages, which stay white in dark mode, and snapshots for the AI.
 * Mirrors the light theme's ink palette in styles/globals.css.
 */
const INK_ON_WHITE: Record<string, string> = {
  '--ink-default': '#1f1f1f',
  '--ink-blue': '#1f5fbf',
  '--ink-red': '#d1352b',
  '--ink-green': '#1b8a4b',
  '--ink-orange': '#c2640a',
  '--ink-ai': '#6e56cf',
  '--ink-highlight-yellow': 'rgb(255 214 10 / 0.38)',
  '--ink-highlight-green': 'rgb(52 199 89 / 0.3)',
  '--ink-highlight-pink': 'rgb(255 45 146 / 0.25)',
};

export const inkOnWhite: ColorResolver = (color) => {
  const variable = inkVariable(color);
  if (!variable) return color;
  return INK_ON_WHITE[variable] ?? inkOnWhite('ink.default');
};

/**
 * For HTML, where CSS variables follow theme changes by themselves. Text on a PDF page
 * (`onPage`) stays dark, because the page stays white.
 */
export function inkCssColor(color: InkColor, onPage = false): string {
  const variable = inkVariable(color);
  if (onPage || !variable) return inkOnWhite(color);
  return `var(${variable}, var(${DEFAULT_INK_VARIABLE}))`;
}

/** The current theme's colors for canvas painting, cached until the theme changes. */
export class ThemeColors {
  private readonly cache = new Map<string, string>();
  private readonly observer: MutationObserver;

  constructor(onChange: () => void) {
    // The theme is a class on <html>.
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

  /** The value of a design token such as "--paper". */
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
