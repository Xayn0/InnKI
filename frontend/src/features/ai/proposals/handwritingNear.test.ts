import { describe, expect, it } from 'vitest';
import {
  capitalHeight,
  inkWidth,
  rectUnion,
  type SceneData,
  type StrokeElement,
  median,
} from '@/features/canvas';
import { writeByHand } from '@/features/handwriting';
import type { CanvasProposal } from '../protocol';
import { block, contextWith, page as pdfPage, rect, sceneOf } from '../testing/fixtures';
import { WrittenPage } from '../testing/WrittenPage';
import type { Writers } from './composeResult';
import { handNear, letterHeightNear } from './handwritingNear';
import { materializeProposal } from './materializeProposal';

const LINES = ['Let $n$ be an odd number', '$n = 2k + 1$, so $n^2 = 4k^2 + 4k + 1$'];
const PEN = { color: 'ink.default', size: 2.5 };

function writtenWith(strokes: StrokeElement[], pressure: number): StrokeElement[] {
  return strokes.map((stroke) => ({
    ...stroke,
    points: stroke.points.map((value, index) => (index % 3 === 2 ? pressure : value)),
  }));
}

function usualWidth(strokes: readonly StrokeElement[]): number {
  return median(strokes.map(inkWidth).toSorted((a, b) => a - b))!;
}

describe.each([22, 150])('next to letters %s high', (letter) => {
  const write = () => new WrittenPage().write(LINES, { x: 0, y: 0 }, letter);
  const answerTo = async (strokes: readonly StrokeElement[]) => {
    const hand = handNear(rectUnion(strokes)!, strokes, PEN, letter);
    const data = { kind: 'markdown', markdown: 'Then $n^2$ is odd' } as const;
    return (await writeByHand(data, { ...hand, letterHeight: letter }, Infinity)).strokes;
  };

  it.each([0.15, 0.5, 0.85])('lines are as thick as with the pressure %s', async (pressure) => {
    const strokes = writtenWith(await write(), pressure);
    const share = usualWidth(await answerTo(strokes)) / usualWidth(strokes);
    expect(Math.abs(share - 1)).toBeLessThan(0.12);
  });

  it('lines are as thin as those of a fast mouse', async () => {
    const strokes = (await write()).map((stroke) => ({ ...stroke, simulatePressure: true }));
    const share = usualWidth(await answerTo(strokes)) / usualWidth(strokes);
    expect(Math.abs(share - 1)).toBeLessThan(0.15);
  });
});

it('large letters on an empty page get a pen that is thick enough for them', () => {
  expect(handNear(rect(0, 0, 100, 100), [], PEN, 22)).toEqual(PEN);
  expect(handNear(rect(0, 0, 100, 100), [], PEN, 150).size).toBeGreaterThan(10);
});

describe('the scale of typed answers and marks', () => {
  const SIZE = { width: 200, height: 100 };
  const writers: Writers = { size: async () => SIZE, write: writeByHand };
  const anchor = { regionId: 'work' };
  const write: CanvasProposal = {
    id: 'p',
    kind: 'write',
    style: 'typed',
    markdown: 'x',
    anchor,
    placement: 'below',
    width: 'medium',
  };
  const mark: CanvasProposal = {
    id: 'p',
    kind: 'annotate',
    style: 'circle',
    target: anchor,
    note: 'Sign error',
  };
  const edit: CanvasProposal = { id: 'p', kind: 'edit', blockId: 'work', markdown: 'new' };

  async function addTo(scene: SceneData, proposal: CanvasProposal, zoom = 1) {
    const elements = Object.values(scene.elements);
    const bounds = rectUnion(elements) ?? rect(0, 0, 0, 0);
    const context = contextWith([{ id: 'work', bounds, elementIds: scene.order }]);
    const surroundings = { scene, viewport: rect(0, 0, 9000, 6000), zoom, pending: [] };
    const made = await materializeProposal(proposal, context, () => surroundings, writers);
    const pending = made?.proposal;
    if (pending?.kind === 'mark') return pending.element;
    if (pending?.kind === 'edit') return pending.replacement;
    const [element] = pending?.kind === 'add' ? pending.elements : [];
    if (element?.type !== 'block') throw new Error('Expected something typed');
    return element;
  }

  it.each([15, 22, 150])('fits letters %s high', async (letter) => {
    const page = new WrittenPage();
    await page.write(LINES, { x: 100, y: 100 }, letter);
    for (const proposal of [write, mark]) {
      const { scale } = await addTo(page.scene(), proposal);
      expect(scale! / (letter / 22)).toBeGreaterThan(0.85);
      expect(scale! / (letter / 22)).toBeLessThan(1.15);
    }
    const typed = await addTo(page.scene(), write);
    expect(typed.width).toBeCloseTo(SIZE.width * typed.scale!);
    expect(typed.height).toBeCloseTo(SIZE.height * typed.scale!);
  });

  it('is that of typed content where nobody has written by hand', async () => {
    const large = sceneOf({ ...block('work', rect(100, 100, 600, 300)), scale: 3 });
    for (const proposal of [write, mark, edit]) {
      expect((await addTo(large, proposal, 0.5)).scale).toBe(3);
    }
  });

  it('is the usual one on a PDF, however far away the user looks at it', async () => {
    const pdf = sceneOf(pdfPage('work', rect(0, 0, 800, 1100)));
    expect((await addTo(pdf, mark, 0.5)).scale).toBe(1);
  });

  it('makes text as large as usual on the screen on an empty page', async () => {
    expect((await addTo(sceneOf(), write, 0.2)).scale).toBe(5);
  });

  it('grows with a new version of a small block next to large writing', async () => {
    const page = new WrittenPage();
    await page.write(LINES, { x: 100, y: 100 }, 150);
    const answer = block('work', rect(100, 900, 200, 100));
    const scene = sceneOf(...Object.values(page.scene().elements), answer);
    expect((await addTo(scene, edit)).scale).toBeGreaterThan(5);
  });

  it('keeps a large matrix height when dense small equations sit right beside it', async () => {
    const page = new WrittenPage();
    const bigStrokes = await page.write(['$A = 12$', '$B = 34$'], { x: 500, y: 100 }, 120);
    const smallStrokes = await page.write(
      [
        '$x_1 + x_2 + x_3 = 0$',
        '$y_1 + y_2 + y_3 = 0$',
        '$z_1 + z_2 + z_3 = 0$',
        '$w_1 + w_2 = 0$',
      ],
      { x: 100, y: 100 },
      30,
    );
    expect(smallStrokes.length).toBeGreaterThanOrEqual(40);
    const scene = page.scene();
    const bigBounds = rectUnion(bigStrokes)!;
    const smallBounds = rectUnion(smallStrokes)!;
    const ctx = contextWith([
      { id: 'small', bounds: smallBounds, elementIds: smallStrokes.map((s) => s.id) },
      { id: 'big', bounds: bigBounds, elementIds: bigStrokes.map((s) => s.id) },
    ]);
    const surroundings = { scene, viewport: rect(0, 0, 3000, 2000), zoom: 1, pending: [] };
    const written = await materializeProposal(
      {
        id: 'p-w',
        kind: 'write',
        style: 'handwriting',
        markdown: 'Ok',
        anchor: { regionId: 'big' },
        placement: 'right',
        width: 'medium',
      },
      ctx,
      () => surroundings,
    );
    const replaced = await materializeProposal(
      {
        id: 'p-r',
        kind: 'replace',
        style: 'handwriting',
        regionIds: ['big'],
        markdown: 'Ok',
      },
      ctx,
      () => surroundings,
    );
    if (written?.proposal?.kind !== 'add' || replaced?.proposal?.kind !== 'replace') {
      throw new Error('Expected add and replace');
    }
    expect(written.proposal.letterHeight!).toBeGreaterThan(80);
    expect(replaced.proposal.letterHeight!).toBeGreaterThan(80);
  });

  it('ignores slightly slanted minus signs when measuring capitalHeight', () => {
    const letters = Array.from({ length: 5 }, (_, i): StrokeElement => ({
      id: `l-${i}`,
      type: 'stroke',
      author: 'user',
      createdAt: 0,
      tool: 'pen',
      color: 'ink.default',
      size: 4,
      simulatePressure: false,
      x: i * 80,
      y: 0,
      width: 40,
      height: 120,
      points: [0, 0, 0.5, 40, 120, 0.5],
    }));
    const minuses = Array.from({ length: 8 }, (_, i): StrokeElement => ({
      id: `m-${i}`,
      type: 'stroke',
      author: 'user',
      createdAt: 0,
      tool: 'pen',
      color: 'ink.default',
      size: 4,
      simulatePressure: false,
      x: i * 60,
      y: 160,
      width: 48,
      height: 22,
      points: [0, 0, 0.5, 48, 22, 0.5],
    }));
    expect(capitalHeight([...letters, ...minuses])!).toBeGreaterThan(95);
  });

  it('does not shrink default scale when zoomed in on an empty page', async () => {
    expect((await addTo(sceneOf(), write, 4)).scale).toBe(1);
  });

  it('prefers ink.default as the base color when preferDefaultColor is true on mixed notes', () => {
    const strokes: StrokeElement[] = [
      {
        id: 'd1',
        type: 'stroke',
        author: 'user',
        createdAt: 0,
        tool: 'pen',
        color: 'ink.default',
        size: 3,
        simulatePressure: false,
        x: 0,
        y: 0,
        width: 10,
        height: 22,
        points: [0, 0, 0.5, 10, 22, 0.5],
      },
      ...Array.from({ length: 4 }, (_, i): StrokeElement => ({
        id: `b${i}`,
        type: 'stroke',
        author: 'user',
        createdAt: 0,
        tool: 'pen',
        color: 'ink.blue',
        size: 3,
        simulatePressure: false,
        x: 20 + i * 15,
        y: 0,
        width: 10,
        height: 22,
        points: [0, 0, 0.5, 10, 22, 0.5],
      })),
    ];
    expect(handNear(rect(0, 0, 100, 30), strokes, PEN, 22, false).color).toBe('ink.blue');
    expect(handNear(rect(0, 0, 100, 30), strokes, PEN, 22, true).color).toBe('ink.default');
  });

  it('falls back to ink.default for mixed multi-color strokes even without preferDefaultColor', () => {
    const strokes: StrokeElement[] = [
      ...['ink.red', 'ink.red', 'ink.blue', 'ink.blue', 'ink.default'].map(
        (color, i): StrokeElement => ({
          id: `m${i}`,
          type: 'stroke',
          author: 'user',
          createdAt: 0,
          tool: 'pen',
          color,
          size: 3,
          simulatePressure: false,
          x: i * 18,
          y: 0,
          width: 10,
          height: 22,
          points: [0, 0, 0.5, 10, 22, 0.5],
        }),
      ),
    ];
    expect(handNear(rect(0, 0, 100, 30), strokes, PEN, 22, false).color).toBe('ink.default');
  });

  it('matches local large AI strokes instead of shrinking to distant small user strokes', () => {
    const distantUser = Array.from({ length: 20 }, (_, i): StrokeElement => ({
      id: `u-${i}`,
      type: 'stroke',
      author: 'user',
      createdAt: 0,
      tool: 'pen',
      color: 'ink.default',
      size: 2,
      simulatePressure: false,
      x: 5000 + i * 18,
      y: 5000,
      width: 12,
      height: 22,
      points: [0, 0, 0.5, 12, 22, 0.5],
    }));
    const localAi = Array.from({ length: 10 }, (_, i): StrokeElement => ({
      id: `a-${i}`,
      type: 'stroke',
      author: 'ai',
      createdAt: 0,
      tool: 'pen',
      color: 'ink.blue',
      size: 5,
      simulatePressure: false,
      x: 100 + i * 50,
      y: 100,
      width: 40,
      height: 120,
      points: [0, 0, 0.5, 40, 120, 0.5],
    }));

    const nearAi = letterHeightNear(rect(100, 100, 400, 120), [...distantUser, ...localAi], 22);
    expect(nearAi).toBeGreaterThan(95);

    const nearUser = letterHeightNear(rect(5000, 5000, 300, 40), [...distantUser, ...localAi], 22);
    expect(nearUser).toBeLessThan(30);
  });

  it('still prefers local user strokes over nearby AI strokes when enough user strokes are local', () => {
    const localUser = Array.from({ length: 8 }, (_, i): StrokeElement => ({
      id: `lu-${i}`,
      type: 'stroke',
      author: 'user',
      createdAt: 0,
      tool: 'pen',
      color: 'ink.default',
      size: 3,
      simulatePressure: false,
      x: 100 + i * 25,
      y: 100,
      width: 18,
      height: 40,
      points: [0, 0, 0.5, 18, 40, 0.5],
    }));
    const localAi = Array.from({ length: 12 }, (_, i): StrokeElement => ({
      id: `la-${i}`,
      type: 'stroke',
      author: 'ai',
      createdAt: 0,
      tool: 'pen',
      color: 'ink.blue',
      size: 6,
      simulatePressure: false,
      x: 100 + i * 50,
      y: 200,
      width: 40,
      height: 140,
      points: [0, 0, 0.5, 40, 140, 0.5],
    }));

    const measured = letterHeightNear(rect(100, 100, 250, 80), [...localUser, ...localAi], 22);
    expect(measured).toBeGreaterThan(30);
    expect(measured).toBeLessThan(55);
  });
});
