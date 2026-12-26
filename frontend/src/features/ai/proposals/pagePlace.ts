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
  anchor: Rect;

  section: PageSection | null;

  others: Rect[];

  strokes: StrokeElement[];

  lines: TextLines | null;
}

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

const known = new WeakMap<SceneData, PageSection[]>();

function sectionsIn(scene: SceneData): PageSection[] {
  const sections = known.get(scene) ?? readPage(scene).sections;
  known.set(scene, sections);
  return sections;
}

function sectionOf(
  { rect, elementIds }: ResolvedAnchor,
  sections: readonly PageSection[],
): PageSection | null {
  const named = new Set(elementIds);
  const holding = sections.filter(({ regions }) =>
    regions.some((region) => region.elementIds.some((id) => named.has(id))),
  );
  if (holding.length > 0) return holding.length === 1 ? (holding[0] ?? null) : null;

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
