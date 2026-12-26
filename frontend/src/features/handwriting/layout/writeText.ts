import type { InkColor } from '@/features/canvas/model/types';
import { GLYPH_HEIGHT, type Glyph, type LetterStyle } from '../glyphs/findGlyph';
import { lettersOf } from '../glyphs/lettersOf';
import { advance } from '../glyphs/outline';
import type { Hand } from '../pen/Hand';
import { mapLine, type PenLine } from '../pen/line';
import type { Box } from './box';

export interface TextStyle {
  size: number;

  firm?: boolean;

  color?: InkColor;
  letters?: LetterStyle;
}

export const WORD_SPACE = 0.5;

const LETTER_GAP = 11;

const PUNCTUATION_GAP = 17;

const STRETCH = 1.14;

const VARIATION = {
  width: 0.14,
  height: 0.11,
  slant: 0.09,

  barSlant: 0.025,
  gap: 0.6,
  baseline: 4.5,
  point: 2.6,
  bow: 6,
};

const RUNS_ON = /^[acdehilmntu][eimnpruvwy]$/;
const RUN_ON_CHANCE = 0.4;

export function writeText(text: string, style: TextStyle, hand: Hand): Box {
  const scale = style.size / GLYPH_HEIGHT;
  const box: Box = { lines: [], width: 0, ascent: 0, descent: 0 };

  let x = 0;

  let previous: { letter: string; glyph: Glyph; stem?: PenLine } | null = null;

  for (const { text: letter, glyphs } of lettersOf(text, style.letters)) {
    const glyph = hand.pick(glyphs);
    if (!glyph) {
      x = box.width / scale + WORD_SPACE * GLYPH_HEIGHT;
      previous = null;
      continue;
    }
    const usualGap = /[.,:;!?'"“”„’]/.test(letter) ? PUNCTUATION_GAP : LETTER_GAP;
    const gap = usualGap * (1 + hand.vary(VARIATION.gap));
    x = previous
      ? x + advance(previous.glyph.outline, glyph.outline, gap, GLYPH_HEIGHT) * STRETCH
      : x - glyph.outline.left * STRETCH + (x > 0 ? gap : 0);

    const lines = vary(glyph, isBar(letter), hand).map((line): PenLine => {
      const placed = mapLine(line, (point) => ({ x: (x + point.x) * scale, y: point.y * scale }));
      return { ...placed, firm: style.firm, color: style.color };
    });
    let [stem] = lines;
    const runsOn = previous !== null && RUNS_ON.test(previous.letter + letter);
    if (runsOn && previous?.stem && stem && hand.chance(RUN_ON_CHANCE)) {
      previous.stem.points.push(...stem.points);
      lines.shift();
      stem = previous.stem;
    }
    box.lines.push(...lines);
    previous = { letter, glyph, stem };

    const { outline } = glyph;
    box.width = (x + outline.right * STRETCH) * scale;
    box.ascent = Math.max(box.ascent, -outline.top * scale);
    box.descent = Math.max(box.descent, outline.bottom * scale);
  }
  return box;
}

function isBar(letter: string): boolean {
  return /[|∣∥‖]/.test(letter);
}

function vary(glyph: Glyph, isUpright: boolean, hand: Hand): PenLine[] {
  const width = STRETCH * (1 + hand.vary(VARIATION.width));
  const height = 1 + hand.vary(VARIATION.height);
  const slant = hand.slant + hand.vary(isUpright ? VARIATION.barSlant : VARIATION.slant);
  const baseline = hand.vary(VARIATION.baseline);
  const bow = hand.vary(VARIATION.bow);
  return glyph.lines.map((line) =>
    mapLine(line, ({ x, y }) => ({
      x:
        x * width -
        y * slant +
        bow * Math.sin((-y / GLYPH_HEIGHT) * Math.PI) +
        hand.vary(VARIATION.point),
      y: y * height + baseline + hand.vary(VARIATION.point),
    })),
  );
}
