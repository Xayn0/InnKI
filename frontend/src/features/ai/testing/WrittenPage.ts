/**
 * A page as somebody could have written it, for tests of how results fit into it. The handwriting
 * engine writes the letters, as strokes of the user.
 */
import { rectUnion, type Point, type SceneData, type StrokeElement } from '@/features/canvas';
import { writeByHand } from '@/features/handwriting';
import { sceneOf } from './fixtures';

/** From one line to the next, in heights of a capital letter. */
const LINE_DISTANCE = 1.8;
const PEN_SIZE = 2;

export class WrittenPage {
  private readonly strokes: StrokeElement[] = [];

  /** Writes lines with capitals `letter` high, indented by the spaces they start with. */
  async write(lines: readonly string[], { x, y }: Point, letter: number): Promise<StrokeElement[]> {
    const written: StrokeElement[] = [];
    let top = y;
    for (const line of lines) {
      const { strokes, size } = await writeByHand(
        { kind: 'markdown', markdown: line.trim() },
        { color: 'ink.red', size: PEN_SIZE, letterHeight: letter },
        Infinity,
      );
      const left = x + (line.length - line.trimStart().length) * letter;
      written.push(
        ...strokes.map((stroke): StrokeElement => ({
          ...stroke,
          author: 'user',
          x: stroke.x + left,
          y: stroke.y + top,
        })),
      );
      top += Math.max(LINE_DISTANCE * letter, size.height + 0.5 * letter);
    }
    this.strokes.push(...written);
    return written;
  }

  /** Draws a line as a hand does: `sway` is how far it leaves the straight way. */
  draw(from: Point, to: Point, sway = 0): StrokeElement {
    const steps = 24;
    const points = Array.from({ length: steps + 1 }, (_, index): Point => {
      const share = index / steps;
      const offset = sway * Math.sin(share * 7);
      const isAcross = Math.abs(to.x - from.x) > Math.abs(to.y - from.y);
      return {
        x: from.x + (to.x - from.x) * share + (isAcross ? 0 : offset),
        y: from.y + (to.y - from.y) * share + (isAcross ? offset : 0),
      };
    });
    return this.trace(points);
  }

  /** Draws one stroke through all of `points`. */
  trace(points: readonly Point[]): StrokeElement {
    const bounds = rectUnion(points.map((point) => ({ ...point, width: 0, height: 0 })));
    if (!bounds) throw new Error('A line has points.');
    const stroke: StrokeElement = {
      ...bounds,
      id: `line-${this.strokes.length}`,
      type: 'stroke',
      author: 'user',
      createdAt: 0,
      tool: 'pen',
      color: 'ink.red',
      size: PEN_SIZE,
      simulatePressure: false,
      points: points.flatMap(({ x, y }) => [x - bounds.x, y - bounds.y, 0.5]),
    };
    this.strokes.push(stroke);
    return stroke;
  }

  scene(): SceneData {
    return sceneOf(...this.strokes);
  }
}

/**
 * The box of a bug report, 30 by 15 letters: slanted, in six strokes, with gaps at two corners. The AI
 * was told about two pieces of ink and two lines that divide the page, and wrote next to it.
 */
const LOOSE_FRAME: ReadonlyArray<ReadonlyArray<readonly [x: number, y: number]>> = [
  [
    [1, 0.5],
    [2.9, 0.5],
    [4.8, 0.5],
  ],
  [
    [1.8, 0.5],
    [0.6, 1.1],
    [0, 1.4],
    [0.8, 2.3],
    [0.9, 3.2],
    [1.6, 5],
    [2.4, 7.5],
    [3, 10.1],
    [3.5, 13.2],
    [4.3, 15.4],
  ],
  [
    [8.7, 0.5],
    [11.2, 0.3],
    [15.2, 0],
    [19.2, 0],
    [23.3, 0.1],
  ],
  [
    [23.6, 0.1],
    [24.5, 0.4],
    [24.9, 2.7],
    [25.3, 6.1],
    [25.8, 9],
    [26.5, 11.3],
    [27.9, 13.3],
    [29.6, 15],
  ],
  [
    [6.4, 15.4],
    [9.1, 15.4],
    [13.1, 14.9],
    [17.3, 14.4],
    [23.7, 14.4],
    [28.4, 14.8],
  ],
  [
    [28.8, 14.9],
    [29.6, 15],
  ],
];

/** Returns its strokes. `letter` is the height of a capital on the page. */
export function drawLooseFrame(page: WrittenPage, at: Point, letter: number): StrokeElement[] {
  return LOOSE_FRAME.map((corners) =>
    page.trace(corners.map(([x, y]) => ({ x: at.x + x * letter, y: at.y + y * letter }))),
  );
}
