/** Whether what the AI adds has the size and the thickness of what is on the page. */
import { describe, expect, it } from 'vitest';
import { inkWidth, rectUnion, type SceneData, type StrokeElement } from '@/features/canvas';
import { writeByHand } from '@/features/handwriting';
import type { CanvasProposal } from '../protocol';
import { median } from '../page/writingSize';
import { block, contextWith, page as pdfPage, rect, sceneOf } from '../testing/fixtures';
import { WrittenPage } from '../testing/WrittenPage';
import type { Writers } from './composeResult';
import { handNear } from './handwritingNear';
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

  /** What a proposal about everything on the page adds to it. */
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
});
