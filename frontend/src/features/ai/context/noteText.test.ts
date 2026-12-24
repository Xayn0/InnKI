import { describe, expect, it, vi } from 'vitest';
import { extractPdfText } from '@/features/pdf';
import { block, page, rect, sceneOf, stroke } from '../testing/fixtures';
import { keepBothEnds, readNoteText, typedText } from './noteText';

vi.mock('@/features/pdf', () => ({
  extractPdfText: vi.fn(
    async ({ elements }: { elements: object }) => `text of ${Object.keys(elements)[0]}`,
  ),
}));

describe('typedText', () => {
  it('has the titles and sources of blocks in reading order, and nothing of the handwriting', () => {
    const titled = block('b2', rect(0, 300, 100, 50), '$x^2$');
    titled.data.title = 'Square';
    const scene = sceneOf(
      titled,
      block('b1', rect(0, 10, 100, 50), 'First'),
      stroke('s', rect(0, 100, 50, 20)),
    );
    expect(typedText(scene)).toBe('First\n\nSquare\n$x^2$');
  });
});

describe('keepBothEnds', () => {
  it('keeps the start and the latest part of a long text', () => {
    const cut = keepBothEnds(`start${'x'.repeat(500)}end`, 100);
    expect(cut.length).toBeLessThanOrEqual(100);
    expect(cut).toMatch(/^start.*\n\[\.\.\.\]\n.*end$/s);
  });

  it('never leaves half of an emoji', () => {
    const cut = keepBothEnds('😀'.repeat(60), 60);
    expect(cut).not.toMatch(/[\uD800-\uDFFF]/u);
  });
});

describe('readNoteText', () => {
  const pages = [0, 1, 2].map((index) => page(`p${index + 1}`, rect(0, index * 1100, 800, 1000)));

  it('starts with the page that the user saw last', async () => {
    const { content, isComplete } = await readNoteText(
      sceneOf(...pages),
      rect(0, 2300, 800, 600),
      1000,
    );
    expect(content).toBe('text of p3\n\ntext of p1\n\ntext of p2');
    expect(isComplete).toBe(true);
  });

  it('stops at the limit and admits it', async () => {
    vi.mocked(extractPdfText).mockClear();
    const typed = block('b', rect(900, 0, 100, 50), 'Mine');
    const { content, isComplete } = await readNoteText(sceneOf(...pages, typed), null, 15);
    expect(content).toBe('Mine\n\ntext of p');
    expect(isComplete).toBe(false);
    expect(extractPdfText).toHaveBeenCalledTimes(1);
  });
});
