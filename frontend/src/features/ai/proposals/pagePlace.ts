/**
 * What is around the work that a result belongs to: its section of the page, and how the user writes
 * there. The result then looks like the next lines of that section. Pure.
 */
import {
  pickElements,
  rectCenter,
  rectRight,
  rectUnion,
  sceneElements,
  type ElementId,
  type Rect,
  type SceneData,
  type StrokeElement,
} from '@/features/canvas';
import type { RunContext } from '../context/buildRunContext';
import type { CanvasRegion } from '../context/findRegions';
import { readPage, type PageSection } from '../page/readPage';
import { readLines, type TextLines } from '../page/textLines';
import { NEW_SECTION, type Anchor } from '../protocol';
import { resolveNeighbor, type ResolvedAnchor } from './resolveAnchor';

export interface PagePlace {
  /** The work that the result goes next to. */
  anchor: Rect;
  /** Null when the result starts a new section, and on an empty page. */
  section: PageSection | null;
  /** The content of the other sections. */
  others: Rect[];
  /** The writing to go by: that of the section, or of the page if the user wrote nothing there. */
  strokes: StrokeElement[];
  /** The lines that the result continues when it goes below. */
  lines: TextLines | null;
}

/** Null on an empty page. */
export function findPagePlace(
  anchor: Anchor,
  context: RunContext,
  scene: SceneData,
): PagePlace | null {
  const sections = sectionsIn(scene);
  if (anchor.regionId === NEW_SECTION) {
    const page = rectUnion(sceneElements(scene));
    const strokes = strokesOf(scene);
    return page && { anchor: page, section: null, others: [], strokes, lines: null };
  }
  const place = resolveNeighbor(anchor, context, scene);
  if (!place) return null;
  const section = sectionOf(place, sections);
  const all = strokesOf(scene);
  if (!section) return { anchor: place.rect, section, others: [], strokes: all, lines: null };
  const { x, width } = place.rect;
  // Next to the lines, there can be others, such as an earlier result.
  const column = section.regions.filter(
    ({ bounds }) => bounds.x < x + width && rectRight(bounds) > x,
  );
  const strokes = strokesIn(section.regions, scene);
  const isByUser = strokes.some(({ author }) => author === 'user');
  return {
    anchor: place.rect,
    section,
    others: sections.filter((other) => other !== section).map(({ bounds }) => bounds),
    strokes: isByUser ? strokes : all,
    lines: readLines(strokesIn(column, scene)),
  };
}

function strokesIn(regions: readonly CanvasRegion[], scene: SceneData): StrokeElement[] {
  return strokesOf(
    scene,
    regions.flatMap(({ elementIds }) => elementIds),
  );
}

/** A scene never changes, and one result asks for its sections several times. */
const known = new WeakMap<SceneData, PageSection[]>();

function sectionsIn(scene: SceneData): PageSection[] {
  const sections = known.get(scene) ?? readPage(scene).sections;
  known.set(scene, sections);
  return sections;
}

/** Null for work that is spread over several sections. */
function sectionOf(
  { rect, elementIds }: ResolvedAnchor,
  sections: readonly PageSection[],
): PageSection | null {
  const named = new Set(elementIds);
  const holding = sections.filter(({ regions }) =>
    regions.some((region) => region.elementIds.some((id) => named.has(id))),
  );
  if (holding.length > 0) return holding.length === 1 ? (holding[0] ?? null) : null;
  // A spot on blank paper.
  const { x, y } = rectCenter(rect);
  const isThere = ({ area }: PageSection) =>
    x >= area.left && x <= area.right && y >= area.top && y <= area.bottom;
  return sections.find(isThere) ?? null;
}

export function strokesOf(
  scene: SceneData,
  ids: readonly ElementId[] = scene.order,
): StrokeElement[] {
  return pickElements(scene, ids).filter((element) => element.type === 'stroke');
}
