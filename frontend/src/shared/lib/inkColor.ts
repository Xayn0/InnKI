/**
 * Safe color parsing and CSS resolution shared by Markdown blocks and handwriting.
 *
 * All colors coming from model output pass through `parseColorToken` so raw CSS strings can never
 * reach a style attribute or canvas stroke.
 */
import type { InkColor } from '@/features/canvas/model/types';

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/;

/** Theme-aware palette keys and common aliases (Map prevents Object.prototype hits like `constructor`). */
const PALETTE_ALIASES: ReadonlyMap<string, InkColor> = new Map([
  ['black', 'ink.default'],
  ['default', 'ink.default'],
  ['ink.default', 'ink.default'],
  ['blue', 'ink.blue'],
  ['ink.blue', 'ink.blue'],
  ['red', 'ink.red'],
  ['ink.red', 'ink.red'],
  ['green', 'ink.green'],
  ['ink.green', 'ink.green'],
  ['orange', 'ink.orange'],
  ['ink.orange', 'ink.orange'],
  ['ink.ai', 'ink.ai'],
]);

/** Friendly color names frequently picked by models that are not standard CSS keywords. */
const FRIENDLY_COLORS: ReadonlyMap<string, string> = new Map([
  ['amber', '#f59e0b'],
  ['emerald', '#10b981'],
  ['rose', '#f43f5e'],
  ['sky', '#0ea5e9'],
  ['mint', '#34d399'],
  ['peach', '#fb923c'],
  ['lilac', '#c084fc'],
]);

/** All 148 standard CSS named colors (CSS Color Module Level 4). */
const CSS_NAMED_COLORS: ReadonlySet<string> = new Set([
  'aliceblue',
  'antiquewhite',
  'aqua',
  'aquamarine',
  'azure',
  'beige',
  'bisque',
  'black',
  'blanchedalmond',
  'blue',
  'blueviolet',
  'brown',
  'burlywood',
  'cadetblue',
  'chartreuse',
  'chocolate',
  'coral',
  'cornflowerblue',
  'cornsilk',
  'crimson',
  'cyan',
  'darkblue',
  'darkcyan',
  'darkgoldenrod',
  'darkgray',
  'darkgreen',
  'darkgrey',
  'darkkhaki',
  'darkmagenta',
  'darkolivegreen',
  'darkorange',
  'darkorchid',
  'darkred',
  'darksalmon',
  'darkseagreen',
  'darkslateblue',
  'darkslategray',
  'darkslategrey',
  'darkturquoise',
  'darkviolet',
  'deeppink',
  'deepskyblue',
  'dimgray',
  'dimgrey',
  'dodgerblue',
  'firebrick',
  'floralwhite',
  'forestgreen',
  'fuchsia',
  'gainsboro',
  'ghostwhite',
  'gold',
  'goldenrod',
  'gray',
  'green',
  'greenyellow',
  'grey',
  'honeydew',
  'hotpink',
  'indianred',
  'indigo',
  'ivory',
  'khaki',
  'lavender',
  'lavenderblush',
  'lawngreen',
  'lemonchiffon',
  'lightblue',
  'lightcoral',
  'lightcyan',
  'lightgoldenrodyellow',
  'lightgray',
  'lightgreen',
  'lightgrey',
  'lightpink',
  'lightsalmon',
  'lightseagreen',
  'lightskyblue',
  'lightslategray',
  'lightslategrey',
  'lightsteelblue',
  'lightyellow',
  'lime',
  'limegreen',
  'linen',
  'magenta',
  'maroon',
  'mediumaquamarine',
  'mediumblue',
  'mediumorchid',
  'mediumpurple',
  'mediumseagreen',
  'mediumslateblue',
  'mediumspringgreen',
  'mediumturquoise',
  'mediumvioletred',
  'midnightblue',
  'mintcream',
  'mistyrose',
  'moccasin',
  'navajowhite',
  'navy',
  'oldlace',
  'olive',
  'olivedrab',
  'orange',
  'orangered',
  'orchid',
  'palegoldenrod',
  'palegreen',
  'paleturquoise',
  'palevioletred',
  'papayawhip',
  'peachpuff',
  'peru',
  'pink',
  'plum',
  'powderblue',
  'purple',
  'rebeccapurple',
  'red',
  'rosybrown',
  'royalblue',
  'saddlebrown',
  'salmon',
  'sandybrown',
  'seagreen',
  'seashell',
  'sienna',
  'silver',
  'skyblue',
  'slateblue',
  'slategray',
  'slategrey',
  'snow',
  'springgreen',
  'steelblue',
  'tan',
  'teal',
  'thistle',
  'tomato',
  'turquoise',
  'violet',
  'wheat',
  'white',
  'whitesmoke',
  'yellow',
  'yellowgreen',
]);

/** Validates a color token from Markdown or MathML, returning null for anything unsafe or unknown. */
export function parseColorToken(raw: string): InkColor | null {
  const token = raw.trim().toLowerCase();
  if (!token) return null;
  const palette = PALETTE_ALIASES.get(token);
  if (palette) return palette;
  const friendly = FRIENDLY_COLORS.get(token);
  if (friendly) return friendly;
  if (HEX_COLOR.test(token)) return token;
  if (CSS_NAMED_COLORS.has(token)) return token;
  return null;
}

/** Resolves a validated `InkColor` to a CSS color value for HTML rendering. */
export function cssColorOf(color: InkColor): string {
  if (color.startsWith('ink.')) {
    return `var(--ink-${color.slice(4)}, var(--ink-default))`;
  }
  return color;
}
