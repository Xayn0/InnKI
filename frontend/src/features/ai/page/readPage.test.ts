import { describe, expect, it } from 'vitest';
import { rectContainsRect, type StrokeElement, capitalHeight } from '@/features/canvas';
import { page as pdfPage, rect, sceneOf } from '../testing/fixtures';
import { WrittenPage } from '../testing/WrittenPage';
import { readPage } from './readPage';
import { readLines } from './textLines';

function sectionsOf(page: WrittenPage, blocks: readonly StrokeElement[][]) {
  const { sections } = readPage(page.scene());
  return blocks.map((block) => {
    const holding = sections.filter(({ regions }) => {
      const ids = new Set(regions.flatMap(({ elementIds }) => elementIds));
      return block.every(({ id }) => ids.has(id));
    });
    return holding.map(({ id }) => id).join();
  });
}

describe('readPage', () => {
  it.each([20, 140])('divides a page along lines, also with letters %s high', async (letter) => {
    const page = new WrittenPage();
    const at = (x: number, y: number) => ({ x: x * letter, y: y * letter });
    const blocks = [
      await page.write(['Matrices', '$A = B$', '$B = C$', '$C = A$'], at(2, 1), letter),
      await page.write(['Code', 'for i in n:'], at(30, 1), letter),

      await page.write(['Sets', '$S = T$'], at(2, 9.4), letter),
    ];
    page.draw(at(1, 9), at(58, 9.1), 0.1 * letter);
    page.draw(at(27, 0), at(27.5, 8.9));
    expect(sectionsOf(page, blocks)).toEqual(['section-1', 'section-2', 'section-3']);

    const { sections, regions } = readPage(page.scene());
    const [matrices, , sets] = sections;
    expect(matrices?.enclosure.right).toBeCloseTo(27 * letter, -2);
    expect(matrices?.enclosure.bottom).toBeLessThan(9.2 * letter);
    expect(sets?.enclosure).toMatchObject({ right: Infinity, bottom: Infinity });
    expect(regions.filter(({ content }) => content?.includes('divides'))).toHaveLength(2);
  });

  it('divides a page at wide gaps, and leaves lines with even distances together', async () => {
    const page = new WrittenPage();
    const blocks = [
      await page.write(['first line', 'second line', 'third line'], { x: 50, y: 50 }, 30),
      await page.write(['another topic', 'and more'], { x: 60, y: 320 }, 30),
      await page.write(['a column', 'next to them', 'with text'], { x: 700, y: 60 }, 30),
    ];
    expect(new Set(sectionsOf(page, blocks)).size).toBe(3);

    const spaced = new WrittenPage();
    for (let line = 0; line < 6; line += 1) {
      await spaced.write(['some words'], { x: 50, y: 50 + line * 110 }, 30);
    }
    expect(readPage(spaced.scene()).sections).toHaveLength(1);
  });

  it('keeps a remark next to a line in the section of that line', async () => {
    const page = new WrittenPage();
    const text = await page.write(['a = 2k', 'b = 3k', 'c = 4k'], { x: 50, y: 50 }, 30);
    const remark = await page.write(['why?'], { x: 500, y: 110 }, 30);
    expect(sectionsOf(page, [text, remark])).toEqual(['section-1', 'section-1']);
  });

  it('does not divide the pages of a PDF', () => {
    const page = new WrittenPage();
    const line = page.draw({ x: 20, y: 500 }, { x: 780, y: 502 });
    const scene = sceneOf(
      pdfPage('p1', rect(0, 0, 800, 1100)),
      pdfPage('p2', rect(0, 1200, 800, 1100)),
      line,
    );
    expect(readPage(scene).sections).toHaveLength(1);
  });

  it('still detects hand-drawn frames when a PDF page is present', async () => {
    const page = new WrittenPage();
    await page.write(['Header text', 'More text'], { x: 40, y: 20 }, 22);
    page.draw({ x: 100, y: 120 }, { x: 500, y: 120 });
    page.draw({ x: 500, y: 120 }, { x: 500, y: 360 });
    page.draw({ x: 500, y: 360 }, { x: 100, y: 360 });
    page.draw({ x: 100, y: 360 }, { x: 100, y: 120 });
    const scene = sceneOf(
      pdfPage('p1', rect(0, 0, 800, 1100)),
      ...Object.values(page.scene().elements),
    );
    expect(readPage(scene).regions.some((r) => r.id === 'frame-1')).toBe(true);
  });

  it('gives every region one section that contains it', async () => {
    const page = new WrittenPage();
    for (let index = 0; index < 6; index += 1) {
      const at = { x: 50 + (index % 3) * 420, y: 60 + Math.floor(index / 3) * 300 };
      await page.write(['$x + 2y = 5$', '$3x - y = 1$'], at, 30);
    }
    const { regions, sections } = readPage(page.scene());
    const listed = sections.flatMap((section) => section.regions.map(({ id }) => id));
    expect(listed.toSorted()).toEqual(regions.map(({ id }) => id).toSorted());
    for (const section of sections) {
      expect(section.regions.every((r) => rectContainsRect(section.bounds, r.bounds))).toBe(true);
    }
  });
});

describe('the size of the writing', () => {
  it.each([12, 60, 400])('is measured for capitals %s high', async (letter) => {
    const page = new WrittenPage();
    const lines = ['Let $S$ be the set of all primes', '$x = 2k + 1$, so $4 \\mid (x - 1)$'];
    const measured = capitalHeight(await page.write(lines, { x: 0, y: 0 }, letter));
    expect(measured! / letter).toBeGreaterThan(0.85);
    expect(measured! / letter).toBeLessThan(1.15);
  });

  it('does not count the lines of "=" and "+" as letters', async () => {
    const page = new WrittenPage();
    const measured = capitalHeight(await page.write(['$x = 7 = 3 + 4 = 7$'], { x: 0, y: 0 }, 400));
    expect(measured! / 400).toBeGreaterThan(0.85);
  });

  it('is unknown without letters', () => {
    expect(capitalHeight([])).toBeNull();
  });
});

describe('readLines', () => {
  it('finds the edge where lines start, although some are indented', async () => {
    const page = new WrittenPage();
    const lines = ['for i in n:', '  s += 1', 'print(s)', '  # done'];
    const read = readLines(await page.write(lines, { x: 100, y: 50 }, 30));
    expect(Math.abs(read!.leftEdge - 100)).toBeLessThan(6);
    expect(read!.distance! / 30).toBeGreaterThan(1.5);
    expect(read!.distance! / 30).toBeLessThan(2.1);
  });

  it('counts exponents and indices to the line they are in', async () => {
    const page = new WrittenPage();
    const lines = ['$n^2 = 4k^2 + 4k + 1$', '$a_1^2 = b_2^2$', '$= 2 (2k^2 + 2k) + 1$'];
    const read = readLines(await page.write(lines, { x: 100, y: 50 }, 150));
    expect(read!.distance! / 150).toBeGreaterThan(1.5);
    expect(read!.distance! / 150).toBeLessThan(2.4);
  });
});
