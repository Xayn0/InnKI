/**
 * How results fit into pages as people write them. Everything but the pictures is real: the regions, the
 * handwriting engine and the search for a place.
 */
import { describe, expect, it } from 'vitest';
import {
  getCanvas,
  rectBottom,
  rectRight,
  rectsIntersect,
  rectUnion,
  type Rect,
  type StrokeElement,
} from '@/features/canvas';
import { buildRunContext, type RunContext } from '../context/buildRunContext';
import { capitalHeight } from '../page/writingSize';
import { NEW_SECTION, type CanvasProposal, type Placement } from '../protocol';
import { openScene, rect } from '../testing/fixtures';
import { WrittenPage } from '../testing/WrittenPage';
import { materializeProposal } from './materializeProposal';

const PROOF = [
  'Claim: every $n \\geq 2$ has a prime divisor.  ',
  'Suppose not, let $n$ be the smallest.  ',
  'Then $n = ab$ with $1 < a < n$.  ',
  'So $p \\mid a \\mid n$, contradiction.',
].join('\n');
const STEP = '$\\Rightarrow b^2 = 3k^2$';
const MATRIX = '\\begin{pmatrix} 1 & 2 & 1 & 9 \\\\ 0 & 1 & 1 & 8 \\\\ 0 & 0 & 2 & 7\\end{pmatrix}';
const CHAIN = `$$${Array(6).fill(MATRIX).join(' \\to ')}$$`;

interface Request {
  /** The work that the model names, or the id of a section. */
  next: readonly StrokeElement[] | string;
  side?: Placement;
  markdown: string;
  screen?: Rect;
}

/** Everything on the page, and what was written on it for a request. */
async function answer(page: WrittenPage, { next, side = 'auto', markdown, screen }: Request) {
  const scene = page.scene();
  const viewport = screen ?? rect(0, 0, 4000, 3000);
  const { close } = openScene('doc', scene, viewport);
  const canvas = getCanvas('doc')!;
  close();
  const settings = {
    scope: 'document',
    answerStyle: 'handwriting',
    pending: [],
  } as const;
  const context = await buildRunContext(canvas, 'Notes', settings);
  const proposal: CanvasProposal = {
    id: 'p',
    kind: 'write',
    style: 'handwriting',
    markdown,
    anchor: { regionId: typeof next === 'string' ? next : regionOf(next, context) },
    placement: side,
    width: 'medium',
  };
  const surroundings = { scene, viewport, zoom: 1, pending: [] };
  const made = await materializeProposal(proposal, context, () => surroundings);
  if (made?.proposal?.kind !== 'add') throw new Error('Expected a new result');
  const strokes = made.proposal.elements.filter((element) => element.type === 'stroke');
  return { strokes, bounds: rectUnion(strokes)!, page: rectUnion(Object.values(scene.elements))! };
}

/** The region that holds the last of these strokes, as for a next step. */
function regionOf(strokes: readonly StrokeElement[], { regions }: RunContext): string {
  const last = strokes.at(-1)!;
  return [...regions.values()].find(({ elementIds }) => elementIds.includes(last.id))!.id;
}

const boundsOf = (strokes: readonly StrokeElement[]) => rectUnion(strokes)!;

function expectClear(result: Rect, page: WrittenPage) {
  const covered = Object.values(page.scene().elements).filter((e) => rectsIntersect(e, result));
  expect(covered).toEqual([]);
}

describe.each([22, 150])('next to letters %s high', (letter) => {
  /** Two topics below each other at the left of the page. */
  async function column() {
    const page = new WrittenPage();
    const at = (y: number) => ({ x: 4 * letter, y: y * letter });
    const first = await page.write(
      ['let $a = 2k$', ' $a^2 = 4k^2$', 'so $4 | a^2$'],
      at(2),
      letter,
    );
    const second = await page.write(['$n = p k$', 'has no divisor', ' and so on'], at(12), letter);
    return { page, first, second };
  }

  it('a result has the size and the line distance of the writing', async () => {
    const { page, second } = await column();
    const { strokes, bounds } = await answer(page, {
      next: second,
      side: 'below',
      markdown: PROOF,
    });
    const size = capitalHeight(strokes)! / capitalHeight(second)!;
    expect(size).toBeGreaterThan(0.85);
    expect(size).toBeLessThan(1.2);
    // Four lines, 1.8 letters from each other.
    expect(bounds.height / letter).toBeGreaterThan(5.5);
    expect(bounds.height / letter).toBeLessThan(8);
  });

  it('the next lines start at the same edge, one line below, also where the screen ends', async () => {
    const { page, second } = await column();
    const screen = rect(0, 0, 60 * letter, rectBottom(boundsOf(second)) + letter);
    const request = { next: second, side: 'below', markdown: PROOF, screen } as const;
    const { bounds } = await answer(page, request);
    expect(Math.abs(bounds.x - 4 * letter)).toBeLessThan(0.7 * letter);
    const gap = bounds.y - rectBottom(boundsOf(second));
    expect(gap / letter).toBeGreaterThan(0.3);
    expect(gap / letter).toBeLessThan(1.5);
    expectClear(bounds, page);
  });

  it('what does not fit between two topics goes beside the first one', async () => {
    const { page, first } = await column();
    const { bounds } = await answer(page, { next: first, side: 'below', markdown: PROOF });
    const beside = bounds.x - rectRight(boundsOf(first));
    expect(beside / letter).toBeGreaterThan(1);
    expect(beside / letter).toBeLessThan(4);
    expect(bounds.y).toBeLessThan(rectBottom(boundsOf(first)));
    expectClear(bounds, page);
  });

  it('a new topic starts clearly below everything', async () => {
    const { page } = await column();
    const { bounds, page: written } = await answer(page, { next: NEW_SECTION, markdown: PROOF });
    expect((bounds.y - rectBottom(written)) / letter).toBeCloseTo(3, 0);
    expect(Math.abs(bounds.x - written.x)).toBeLessThan(letter);
  });
});

describe('on a divided page', () => {
  /** Matrices and code above a line, separated by another one, and sets below it. */
  async function divided() {
    const page = new WrittenPage();
    const matrices = await page.write(
      ['Matrices', '$A = (3, 1)$', '$B = (0, 4)$'],
      { x: 80, y: 60 },
      30,
    );
    const code = await page.write(
      ['Code', 'for i in range(n):', '  s += i'],
      { x: 1180, y: 60 },
      30,
    );
    const sets = await page.write(['Sets', '$S = \\{1, 2\\}$'], { x: 90, y: 620 }, 30);
    page.draw({ x: 30, y: 560 }, { x: 2100, y: 580 }, 4);
    page.draw({ x: 1100, y: 20 }, { x: 1090, y: 555 }, 3);
    return { page, matrices, code, sets };
  }

  const matricesArea = rect(0, 0, 1100, 560);

  it.each<[string, Placement, string]>([
    ['a next step', 'below', STEP],
    ['a text', 'right', PROOF],
    ['a text without a side', 'auto', PROOF],
    ['a row of matrices', 'auto', CHAIN],
  ])('%s stays in its section', async (_, side, markdown) => {
    const { page, matrices } = await divided();
    const { bounds } = await answer(page, { next: matrices, side, markdown });
    expectClear(bounds, page);
    expect(rectRight(bounds)).toBeLessThan(rectRight(matricesArea));
    expect(rectBottom(bounds)).toBeLessThan(rectBottom(matricesArea));
  });

  it('something for a section as a whole goes to its end', async () => {
    const { page, code } = await divided();
    const { bounds } = await answer(page, { next: 'section-2', markdown: 'return s' });
    expect(Math.abs(bounds.x - 1180)).toBeLessThan(30);
    expect(bounds.y).toBeGreaterThan(rectBottom(boundsOf(code)));
    expect(rectBottom(bounds)).toBeLessThan(560);
  });

  it('what does not fit into a section goes below everything instead of crossing a line', async () => {
    const { page, matrices, sets } = await divided();
    const long = Array(4).fill(PROOF).join('  \n');
    const { bounds } = await answer(page, { next: matrices, side: 'below', markdown: long });
    expectClear(bounds, page);
    expect(bounds.y).toBeGreaterThan(rectBottom(boundsOf(sets)));
    expect(Math.abs(bounds.x - 80)).toBeLessThan(30);
  });
});

it('matrices of one chain stand side by side, and then go on in a new row', async () => {
  const page = new WrittenPage();
  const system = await page.write([`$${MATRIX}$`], { x: 100, y: 100 }, 30);
  const { bounds } = await answer(page, { next: system, side: 'below', markdown: CHAIN });
  const matrix = boundsOf(system);
  expect(bounds.width / matrix.width).toBeGreaterThan(3);
  expect(bounds.height / matrix.height).toBeGreaterThan(1.9);
  expect(bounds.height / matrix.height).toBeLessThan(2.8);
});
