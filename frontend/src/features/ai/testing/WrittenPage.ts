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
