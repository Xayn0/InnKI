/**
 * Reads how the user has organised a page: what is on it, and the sections it is divided into, by lines
 * or by wide gaps. The AI gets to know them, and results stay in the section they belong to. Pure.
 */
import {
  rectUnion,
  sceneElements,
  type CanvasElement,
  type ElementId,
  type Limits,
  type Rect,
  type SceneData,
  type StrokeElement,
} from '@/features/canvas';
import { findRegions, type CanvasRegion } from '../context/findRegions';
import { divideByGaps, divideByLines, type Part } from './divide';
import { findDividers, type Divider } from './dividers';
import { readLines } from './textLines';
import { capitalHeight } from './writingSize';

export interface PageSection {
  id: string;
  regions: CanvasRegion[];
  /** The content, without the free paper around it. */
  bounds: Rect;
  /** Up to the next section. */
  area: Limits;
  /** Up to the lines that the user has drawn. */
  enclosure: Limits;
}

export interface Page {
  /** Selected ones first, then in reading order. */
  regions: CanvasRegion[];
  /** In reading order. */
  sections: PageSection[];
}

export const EVERYWHERE: Limits = {
  left: -Infinity,
  top: -Infinity,
  right: Infinity,
  bottom: Infinity,
};
/** On a page without handwriting. */
const USUAL_LETTER = 22;

/** Handwriting that is taller than \`maxHeight\` becomes several regions. */
export function readPage(
  scene: SceneData,
  selection: readonly ElementId[] = [],
  maxHeight = Infinity,
): Page {
  const elements = sceneElements(scene);
  const strokes = strokesAmong(elements);
  const letter = capitalHeight(strokes.filter(({ author }) => author === 'user')) ?? USUAL_LETTER;
  // The pages of a PDF have their own order. What is written on them does not divide them.
  const isPdf = elements.some(({ type }) => type === 'pdf-page');
  const dividers = isPdf ? [] : findDividers(strokes, letter);
  const dividerIds = new Set(dividers.flatMap(({ elementIds }) => elementIds));
  const content = elements.filter(({ id }) => !dividerIds.has(id));

  const regions: CanvasRegion[] = [];
  const sections: PageSection[] = [];
  let inkCount = 0;
  for (const { items, area: enclosure } of divideByLines(
    { items: content, area: EVERYWHERE },
    dividers,
  )) {
    const found = findRegions(items, selection, maxHeight, inkCount + 1);
    inkCount += found.filter(({ kind }) => kind === 'ink').length;
    regions.push(...found);
    const lineGap = readLines(strokesAmong(items))?.gap ?? 0;
    const whole: Part<CanvasRegion> = { items: found, area: enclosure };
    const parts = isPdf ? [whole] : divideByGaps(whole, letter, lineGap);
    for (const part of parts) {
      const bounds = rectUnion(part.items.map((region) => region.bounds));
      if (!bounds) continue;
      const id = `section-${sections.length + 1}`;
      sections.push({ id, regions: part.items, bounds, area: part.area, enclosure });
    }
  }
  regions.push(
    ...dividers.map((divider, index) => describeDivider(divider, inkCount + 1 + index, selection)),
  );
  return {
    regions: regions.toSorted((a, b) => Number(b.selected) - Number(a.selected)),
    sections,
  };
}

/** A region as well, because the user may want to get rid of it. */
function describeDivider(
  { bounds, elementIds }: Divider,
  number: number,
  selection: readonly ElementId[],
): CanvasRegion {
  return {
    id: `ink-${number}`,
    kind: 'ink',
    elementIds,
    bounds,
    selected: elementIds.some((id) => selection.includes(id)),
    content: 'A line that divides the page',
  };
}

function strokesAmong(elements: readonly CanvasElement[]): StrokeElement[] {
  return elements.filter((element) => element.type === 'stroke');
}
