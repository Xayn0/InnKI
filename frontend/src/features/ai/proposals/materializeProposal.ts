import { nanoid } from 'nanoid';
import { BLOCK_WIDTHS } from '@/features/blocks';
import {
  intersection,
  pickElements,
  rectArea,
  rectCenter,
  rectContainsPoint,
  rectsIntersect,
  rectUnion,
  sceneElements,
  useToolStore,
  type BlockData,
  type CanvasElement,
  type ElementId,
  type Point,
  type Rect,
  type SceneData,
  type Size,
} from '@/features/canvas';
import { drawOverlaySketch, drawSketch } from '@/features/handwriting';
import { assertNever } from '@/shared/lib/assert';
import type { RunContext } from '../context/buildRunContext';
import { resolveElement, resolveElementIds, resolveRegion } from '../context/resolveId';
import { readLines } from '../page/textLines';
import type {
  Anchor,
  AnswerStyle,
  CanvasProposal,
  Placement,
  SizeHint,
  WidthHint,
} from '../protocol';
import {
  findPosition,
  findRoomInPlaceOf,
  freeRoomFor,
  insideArea,
  letterAt,
  placeInside,
  widthInSection,
  type Surroundings,
} from './blockPlacement';
import {
  composeResult,
  newBlock,
  roomFor,
  sizeTyped,
  WRITERS,
  type Writers,
} from './composeResult';
import { occupiedAreas } from './footprint';
import { handNear, scaleFor, surroundingWritingHeight, writingStrokesOf } from './handwritingNear';
import { enclosingInterior } from './innerBox';
import { letterOf, materializeMove } from './moveProposal';
import { findOriginal, pendingAmong, removableElements, targetOf } from './originals';
import { findPagePlace, strokesOf } from './pagePlace';
import { changesAnyOf, type PendingProposal, type TargetElement } from './PendingProposal';
import { placeMark } from './placeMark';
import { resolveContainer } from './resolveAnchor';

type LookAround = () => Surroundings;

type ProposalOf<Kind extends CanvasProposal['kind']> = Extract<CanvasProposal, { kind: Kind }>;

export interface Materialized {
  proposal: PendingProposal | null;

  takesBack: string[];
}

export interface ReplaceHint {
  target: TargetElement[];

  exceptIds?: readonly ElementId[];

  takesBack: readonly string[];

  area: Rect | null;

  letterHeight?: number;
}

interface Workplace {
  context: RunContext;
  lookAround: LookAround;
  writers: Writers;
  replacing?: ReplaceHint;
}

export async function materializeProposal(
  proposal: CanvasProposal,
  context: RunContext,
  lookAround: LookAround,
  writers: Writers = WRITERS,
  replacing?: ReplaceHint,
): Promise<Materialized | null> {
  const workplace: Workplace = { context, lookAround, writers, replacing };
  const { id } = proposal;
  switch (proposal.kind) {
    case 'write': {
      const { markdown, title } = proposal;
      return addNew(proposal, { kind: 'markdown', markdown, title }, workplace);
    }
    case 'graph': {
      const { graph, title } = proposal;
      return addNew(proposal, { kind: 'graph', graph, title }, workplace);
    }
    case 'plot': {
      const { plot, title } = proposal;

      const style = proposal.style ?? context.answerStyle;
      return addNew({ ...proposal, style }, { kind: 'plot', plot, title }, workplace);
    }
    case 'sketch':
      return materializeSketch(proposal, workplace);
    case 'annotate':
      return only(placeMark(proposal, context, lookAround()));
    case 'edit':
      return edit(proposal, workplace);
    case 'replace': {
      const { regionIds, style, markdown, title, size } = proposal;
      return replace(id, regionIds, style, { kind: 'markdown', markdown, title }, size, workplace);
    }
    case 'move':
      return materializeMove(proposal, workplace);
    case 'erase':
      return erase(proposal, context, lookAround());
    case 'document': {
      const { style, title, sections } = proposal;
      return only({ id, kind: 'document', style, title, sections });
    }
    default:
      return assertNever(proposal);
  }
}

function only(proposal: PendingProposal | null): Materialized | null {
  return proposal && { proposal, takesBack: [] };
}

interface NewContent {
  id: string;
  style: AnswerStyle;
  anchor: Anchor;
  placement: Placement;
  width?: WidthHint;
  size?: SizeHint;
}

async function addNew(
  { id, style, anchor, placement, width, size }: NewContent,
  data: BlockData,
  { context, lookAround, writers, replacing }: Workplace,
): Promise<Materialized> {
  const before = lookAround();
  const exceptIds: ElementId[] = replacing?.exceptIds
    ? [...replacing.exceptIds]
    : (replacing?.target.map((t) => t.id) ?? []);
  const container = placement === 'inside' ? resolveContainer(anchor, context, before.scene) : null;
  const frameInside =
    placement === 'inside'
      ? (insideArea(anchor, context, before.scene, exceptIds) ?? undefined)
      : placement === 'auto' && replacing?.area
        ? (enclosingInterior(replacing.area, exceptIds, before.scene) ?? undefined)
        : undefined;
  const fillFree =
    !frameInside && size === 'fill' ? freeRoomFor(anchor, context, before, exceptIds) : undefined;
  const fitInside = frameInside ?? fillFree;
  const surroundingLetter =
    frameInside && !container?.isExplicitBox
      ? surroundingWritingHeight(frameInside, before.scene, before.zoom)
      : null;
  const hasExplicitColors = data.kind === 'markdown' && /\\textcolor\b/i.test(data.markdown);
  const replacedElements =
    !fitInside && replacing?.area ? pickElements(before.scene, exceptIds) : [];
  const place = fitInside
    ? { anchor: fitInside, strokes: strokesOf(before.scene), lines: null }
    : replacing?.area
      ? {
          anchor: replacing.area,
          strokes: writingStrokesOf(replacedElements, strokesOf(before.scene)),
          lines: readLines(replacedElements.filter((el) => el.type === 'stroke')),
        }
      : findPagePlace(anchor, context, before.scene);
  const maxWidth =
    fitInside || replacing?.area ? undefined : widthInSection(anchor, placement, context, before);
  const result = await composeResult(
    data,
    {
      style,
      width,
      size,
      currentLetter: replacing?.letterHeight,
      originalWidth: fitInside || size ? undefined : replacing?.area?.width,
      place,
      maxWidth,
      fitInside,
      surroundingLetter,
      hasExplicitColors,
      surroundings: before,
    },
    writers,
  );

  const surroundings = lookAround();
  const takesBack = [
    ...earlierVersions(data.title, context, surroundings.pending),
    ...(replacing?.takesBack ?? []),
  ];
  const cleared = without(surroundings, takesBack);
  const position =
    fitInside && result.fitsInside !== false
      ? placeInside(result.size, fitInside, cleared.pending, surroundings.scene)
      : fitInside
        ? findPosition(result.size, anchor, 'below', context, cleared, exceptIds)
        : replacing?.area
          ? findRoomInPlaceOf(
              replacing.area,
              exceptIds,
              result.size,
              cleared,
              replacing.target.length > 0,
            )
          : findPosition(result.size, anchor, placement, context, cleared, exceptIds);

  const content = result.placeAt(position);
  if (replacing && replacing.target.length > 0) {
    return {
      proposal: { id, kind: 'replace', ...content, target: replacing.target, showsOriginal: false },
      takesBack,
    };
  }
  return { proposal: { id, kind: 'add', ...content }, takesBack };
}

function earlierVersions(
  title: string | undefined,
  context: RunContext,
  pending: readonly PendingProposal[],
): string[] {
  if (!title) return [];
  const earlier = new Set([...context.regions.values()].map(({ proposalId }) => proposalId));
  return pending
    .filter((other) => other.kind === 'add' && other.data.title === title && earlier.has(other.id))
    .map((other) => other.id);
}

function without(surroundings: Surroundings, proposalIds: readonly string[]): Surroundings {
  const pending = surroundings.pending.filter(({ id }) => !proposalIds.includes(id));
  return { ...surroundings, pending };
}

async function edit(
  { id, blockId, markdown, title }: ProposalOf<'edit'>,
  workplace: Workplace,
): Promise<Materialized> {
  const { context, lookAround, writers } = workplace;
  const { scene, pending } = lookAround();
  const [earlier] = pendingAmong([blockId], context, pending);
  if (earlier && 'data' in earlier && earlier.kind !== 'edit') {
    const data: BlockData = { kind: 'markdown', markdown, title: title ?? earlier.data.title };
    return replace(id, [blockId], 'typed', data, undefined, workplace);
  }
  const resolved = resolveElement(blockId, context, scene);
  const block = resolved?.type === 'block' ? resolved : undefined;
  if (!block) {
    const anchor = { regionId: blockId };
    const content: NewContent = { id, style: 'typed', anchor, placement: 'auto' };
    return addNew(content, { kind: 'markdown', markdown, title }, workplace);
  }

  const realBlockId = block.id;
  const data: BlockData = { kind: 'markdown', markdown, title: title ?? block.data.title };
  const hint = block.width / (block.scale ?? 1) > BLOCK_WIDTHS.medium ? 'wide' : 'medium';
  const before = lookAround();
  const letter = letterAt({ anchor: block, strokes: strokesOf(scene) }, before);
  const room = roomFor(before);
  const { size, scale } = await sizeTyped(data, hint, scaleFor(letter), room, writers);

  const surroundings = lookAround();
  const current = surroundings.scene.elements[realBlockId];
  const position = current ? findRoomInPlaceOf(current, [realBlockId], size, surroundings) : block;
  const { x, y } = current ?? block;
  return {
    proposal: {
      id,
      kind: 'edit',
      blockId: realBlockId,
      data,
      size,
      scale,
      offset: { x: position.x - x, y: position.y - y },
      replacement: newBlock(data, size, scale, position),
    },
    takesBack: earlier?.kind === 'edit' ? [earlier.id] : [],
  };
}

async function replace(
  id: string,
  regionIds: readonly string[],
  style: AnswerStyle,
  data: BlockData,
  size: SizeHint | undefined,
  workplace: Workplace,
): Promise<Materialized> {
  const { context, lookAround, writers } = workplace;
  const before = lookAround();
  const beforeOriginal = findOriginal(regionIds, context, before);
  const area = beforeOriginal.area;
  if (!area) {
    const anchor = { regionId: regionIds[0] };
    return addNew({ id, style, anchor, placement: 'auto', size }, data, workplace);
  }
  const beforeIds = beforeOriginal.elements.map((element) => element.id);
  const beforeEnclosing = enclosingInterior(area, beforeIds, before.scene);
  const fillFree =
    !beforeEnclosing && size === 'fill'
      ? freeRoomFor({ regionId: regionIds[0] }, context, before, beforeIds)
      : undefined;
  const fitInside = beforeEnclosing ?? fillFree;
  const surroundingLetter = beforeEnclosing
    ? surroundingWritingHeight(beforeEnclosing, before.scene, before.zoom)
    : null;
  const options = {
    style,
    size,
    currentLetter: letterOf(beforeOriginal),
    place: {
      anchor: fitInside ?? area,
      strokes: writingStrokesOf(beforeOriginal.elements, strokesOf(before.scene)),
      lines: readLines(beforeOriginal.elements.filter((element) => element.type === 'stroke')),
    },
    originalWidth: fitInside || size ? undefined : area.width,
    fitInside,
    surroundingLetter,
    hasExplicitColors: data.kind === 'markdown' && /\\textcolor\b/i.test(data.markdown),
  };
  const result = await composeResult(data, { ...options, surroundings: before }, writers);

  const surroundings = lookAround();
  const { elements, pending, area: currentArea } = findOriginal(regionIds, context, surroundings);
  const takesBack = pending.map((earlier) => earlier.id);
  const elementIds = elements.map((element) => element.id);
  const enclosing = enclosingInterior(currentArea ?? area, elementIds, surroundings.scene);
  const targetBox = enclosing ?? fillFree;
  const position = targetBox
    ? placeInside(
        result.size,
        targetBox,
        without(surroundings, takesBack).pending.filter(
          (proposal) => !changesAnyOf(proposal, elementIds),
        ),
        surroundings.scene,
      )
    : findRoomInPlaceOf(
        currentArea ?? area,
        elementIds,
        result.size,
        without(surroundings, takesBack),
      );
  const content = result.placeAt(position);
  const withOrphans = withOrphanedAnnotations(
    surroundings.scene,
    elements,
    regionBoxesOf(regionIds, context, surroundings.scene, pending, elements),
  );
  const target = targetOf(withOrphans);
  return {
    proposal:
      target.length > 0
        ? { id, kind: 'replace', ...content, target, showsOriginal: false }
        : { id, kind: 'add', ...content },
    takesBack,
  };
}

function erase(
  { id, regionIds }: ProposalOf<'erase'>,
  context: RunContext,
  { scene, pending }: Surroundings,
): Materialized | null {
  const earlier = pendingAmong(regionIds, context, pending);
  const removable = removableElements(regionIds, context, scene, earlier);
  const elementIds = withOrphanedAnnotations(
    scene,
    removable,
    regionBoxesOf(regionIds, context, scene, earlier, removable),
  ).map((element) => element.id);
  if (earlier.length === 0 && elementIds.length === 0) return null;
  return {
    proposal: elementIds.length > 0 ? { id, kind: 'erase', elementIds } : null,
    takesBack: earlier.map((proposal) => proposal.id),
  };
}

function regionBoxesOf(
  regionIds: readonly string[],
  context: RunContext,
  scene: SceneData,
  pending: readonly PendingProposal[],
  elements: readonly CanvasElement[],
): Rect[] {
  const pendingIds = new Set(pending.map(({ id }) => id));
  const covered = new Set<ElementId>();
  const boxes: Rect[] = [];
  for (const regionId of regionIds) {
    const region = resolveRegion(regionId, context);
    if (!region || (region.proposalId && pendingIds.has(region.proposalId))) continue;
    if (region.kind === 'frame' || region.kind === 'divider') continue;
    const regionElements = pickElements(scene, region.elementIds).filter(
      (element) => !element.locked && element.type !== 'annotation',
    );
    const union = rectUnion(regionElements);
    if (!union) continue;
    boxes.push(union);
    for (const element of regionElements) covered.add(element.id);
  }
  for (const element of elements) {
    if (element.type !== 'annotation' && !covered.has(element.id)) boxes.push(element);
  }
  return boxes;
}

function withOrphanedAnnotations(
  scene: SceneData,
  elements: readonly CanvasElement[],
  regionBoxes: readonly Rect[],
): CanvasElement[] {
  if (regionBoxes.length === 0) return [...elements];
  const included = new Set(elements.map((element) => element.id));
  const extras: CanvasElement[] = [];
  for (const element of sceneElements(scene)) {
    if (element.type !== 'annotation' || element.locked || included.has(element.id)) continue;
    const target: Rect = {
      x: element.x,
      y: element.y,
      width: element.width,
      height: element.height,
    };
    const isDegenerate = target.width < 1 || target.height < 1;
    const center = rectCenter(target);
    const targetArea = Math.max(1, rectArea(target));
    const orphaned = regionBoxes.some((box) => {
      if (isDegenerate) return rectContainsPoint(box, center);
      const overlap = intersection(target, box);
      if (!overlap) return false;
      const ratio = rectArea(overlap) / targetArea;
      return ratio >= 0.6 || (rectContainsPoint(box, center) && ratio >= 0.5);
    });
    if (orphaned) extras.push(element);
  }
  return extras.length > 0 ? [...elements, ...extras] : [...elements];
}

function materializeSketch(
  proposal: ProposalOf<'sketch'>,
  { context, lookAround, replacing }: Workplace,
): Materialized | null {
  const before = lookAround();
  const { anchor, placement, sketch: spec, style, size: sizeHint } = proposal;
  const isOverlay = placement === 'overlay' || spec.coordinateSpace === 'image';

  if (isOverlay) {
    const mapping = context.images[spec.image ?? 0] ?? context.images[0];
    if (!mapping) return null;
    const worldPerPx =
      (mapping.worldRect.width / mapping.widthPx + mapping.worldRect.height / mapping.heightPx) / 2;
    const { pen } = useToolStore.getState().styles;
    const letter = Math.max(16 * worldPerPx, letterAt(null, before));
    const rendered = drawOverlaySketch(spec, mapping, {
      color: pen.color,
      size: Math.max(2 * worldPerPx, pen.size),
      letterHeight: letter,
      slant: 0,
    });
    if (rendered.strokes.length === 0) return null;

    const groupId = nanoid();
    const sourceText = describeSketch(proposal.title, spec);
    const region = anchor.regionId ? resolveRegion(anchor.regionId, context) : undefined;
    const targetIds = anchor.regionId
      ? resolveElementIds(anchor.regionId, context, before.scene)
      : [];
    const anchorElements = targetIds.length > 0 ? pickElements(before.scene, targetIds) : [];
    const currentBounds = rectUnion(anchorElements);
    const membershipIntact =
      region !== undefined &&
      region.elementIds.length > 0 &&
      anchorElements.length === region.elementIds.length &&
      region.elementIds.every((id) => id in before.scene.elements);
    const rebase =
      membershipIntact && currentBounds
        ? { x: currentBounds.x - region.bounds.x, y: currentBounds.y - region.bounds.y }
        : { x: 0, y: 0 };
    const strokes = rendered.strokes.map((stroke, index) => ({
      ...stroke,
      id: nanoid(),
      x: stroke.x + rebase.x,
      y: stroke.y + rebase.y,
      author: 'ai' as const,
      groupId,
      ...(index === 0 && sourceText ? { sourceText } : {}),
    }));
    const target = anchorElements.length > 0 ? targetOf(anchorElements) : undefined;
    return {
      proposal: {
        id: proposal.id,
        kind: 'add',
        data: { kind: 'markdown' as const, markdown: '', title: proposal.title },
        elements: strokes,
        letterHeight: letter,
        isDrawing: true,
        ...(target && target.length > 0 ? { target } : {}),
      },
      takesBack: [],
    };
  }

  const exceptIds: ElementId[] = replacing?.exceptIds
    ? [...replacing.exceptIds]
    : (replacing?.target.map((t) => t.id) ?? []);
  const fitInside =
    placement === 'inside'
      ? (insideArea(anchor, context, before.scene, exceptIds) ?? undefined)
      : undefined;
  const place = fitInside
    ? { anchor: fitInside, strokes: strokesOf(before.scene), lines: null }
    : findPagePlace(anchor, context, before.scene);
  const letter = letterAt(place, before);
  const { pen } = useToolStore.getState().styles;
  const hand = handNear(
    place?.anchor ?? before.viewport,
    place?.strokes ?? strokesOf(before.scene),
    pen,
    letter,
  );

  const targetSize = sketchTargetSize(spec, fitInside, letter, before, sizeHint);
  const isTyped = style === 'typed';
  const rendered = drawSketch(
    spec,
    { ...hand, letterHeight: letter, slant: isTyped ? 0 : hand.slant },
    targetSize,
    isTyped,
  );
  if (rendered.strokes.length === 0) return null;

  const surroundings = lookAround();
  const takesBack = [
    ...earlierVersions(proposal.title, context, surroundings.pending),
    ...(replacing?.takesBack ?? []),
  ];
  const cleared = without(surroundings, takesBack);
  const { viewport } = cleared;

  let position: Point;
  if (fitInside) {
    position = placeInside(rendered.size, fitInside, cleared.pending, cleared.scene);
  } else if (replacing?.area) {
    position = findRoomInPlaceOf(
      replacing.area,
      exceptIds,
      rendered.size,
      cleared,
      replacing.target.length > 0,
    );
  } else {
    const hasAnchor = anchor.regionId !== undefined || anchor.rect !== undefined;
    const hasVisibleObstacles = occupiedAreas(cleared.scene, cleared.pending, exceptIds).some(
      (area) => rectsIntersect(area, viewport),
    );
    if (!hasAnchor && !hasVisibleObstacles) {
      const centered: Point = {
        x: viewport.x + (viewport.width - rendered.size.width) / 2,
        y: viewport.y + (viewport.height - rendered.size.height) / 2,
      };
      position = {
        x: Math.max(centered.x, cleared.corner?.x ?? -Infinity),
        y: Math.max(centered.y, cleared.corner?.y ?? -Infinity),
      };
    } else {
      position = findPosition(rendered.size, anchor, placement, context, cleared, exceptIds);
    }
  }

  const groupId = nanoid();
  const sourceText = describeSketch(proposal.title, spec);
  const strokes = rendered.strokes.map((stroke, index) => ({
    ...stroke,
    id: nanoid(),
    x: stroke.x + position.x,
    y: stroke.y + position.y,
    author: 'ai' as const,
    groupId,
    ...(index === 0 && sourceText ? { sourceText } : {}),
  }));
  const content = {
    data: { kind: 'markdown' as const, markdown: '', title: proposal.title },
    elements: strokes,
    letterHeight: letter,
    isDrawing: true,
  };
  if (replacing && replacing.target.length > 0) {
    return {
      proposal: {
        id: proposal.id,
        kind: 'replace',
        ...content,
        target: replacing.target,
        showsOriginal: false,
      },
      takesBack,
    };
  }
  return {
    proposal: { id: proposal.id, kind: 'add', ...content },
    takesBack,
  };
}

function sketchTargetSize(
  spec: ProposalOf<'sketch'>['sketch'],
  fitInside: Rect | undefined,
  letter: number,
  before: Surroundings,
  sizeHint: SizeHint | undefined,
): Size {
  const specW = spec.width > 0 && Number.isFinite(spec.width) ? spec.width : 1;
  const specH = spec.height > 0 && Number.isFinite(spec.height) ? spec.height : 1;
  if (fitInside) {
    const boxW = fitInside.width * 0.9;
    const boxH = fitInside.height * 0.9;
    const scale = Math.min(boxW / specW, boxH / specH);
    return { width: specW * scale, height: specH * scale };
  }

  const maxW = before.viewport.width * 0.72;
  const maxH = before.viewport.height * 0.72;
  const zoomScale = Math.min(before.zoom, 1);

  let width: number;
  let height: number;
  const [onlyItem] = spec.items;
  if (spec.items.length === 1 && onlyItem?.kind === 'grid') {
    const rows = Math.max(1, onlyItem.rows);
    const cols = Math.max(1, onlyItem.cols);
    const cell = Math.max(letter * 3.4, 88 / zoomScale);
    width = cols * cell;
    height = rows * cell;
  } else {
    const maxSide = Math.max(letter * 11, 260 / zoomScale);
    const baseScale = maxSide / Math.max(specW, specH);
    width = specW * baseScale;
    height = specH * baseScale;
  }

  if (sizeHint === 'fill') {
    const fillScale = Math.min(maxW / width, maxH / height);
    return { width: width * fillScale, height: height * fillScale };
  }
  const factor = sizeHint === 'larger' ? 1.4 : sizeHint === 'smaller' ? 0.7 : 1;
  width *= factor;
  height *= factor;
  const clampScale = Math.min(1, maxW / width, maxH / height);
  return { width: width * clampScale, height: height * clampScale };
}

function describeSketch(title: string | undefined, spec: ProposalOf<'sketch'>['sketch']): string {
  const trimmed = title?.trim();
  if (trimmed) return trimmed;
  const parts = spec.items.map(describeSketchItem).filter((part) => part.length > 0);
  if (parts.length === 0) return 'sketch';
  const shown = parts.slice(0, 3).join(', ');
  const rest = parts.length - 3;
  return rest > 0 ? `${shown} (+${rest} more)` : shown;
}

function describeSketchItem(item: ProposalOf<'sketch'>['sketch']['items'][number]): string {
  switch (item.kind) {
    case 'grid': {
      const base = `${item.rows}x${item.cols} grid`;
      if (!item.cells || item.cells.length === 0) return base;
      const summary = item.cells
        .slice(0, 6)
        .map((cell) => `r${cell.row + 1}c${cell.col + 1}="${cell.text.trim()}"`)
        .join(', ');
      const rest = item.cells.length - 6;
      return rest > 0 ? `${base} (${summary}, +${rest} more)` : `${base} (${summary})`;
    }
    case 'circle': {
      const label = item.label?.trim();
      return label ? `circle "${label}"` : 'circle';
    }
    case 'arc': {
      const label = item.label?.trim();
      return label ? `arc "${label}"` : 'arc';
    }
    case 'line': {
      const dx = Math.abs(item.x2 - item.x1);
      const dy = Math.abs(item.y2 - item.y1);
      const base = dx >= dy * 4 ? 'horizontal line' : dy >= dx * 4 ? 'vertical line' : 'line';
      return item.dashed ? `dashed ${base}` : base;
    }
    case 'arrow': {
      const label = item.label?.trim();
      return label ? `arrow "${label}"` : 'arrow';
    }
    case 'rect': {
      const label = item.label?.trim();
      return label ? `rect "${label}"` : 'rect';
    }
    case 'polygon': {
      const label = item.label?.trim();
      if (label) return `polygon "${label}"`;
      if (item.closed !== false && item.points.length === 3) return 'triangle';
      return 'polygon';
    }
    case 'text':
      return `text "${item.text.trim().slice(0, 24)}"`;
    default:
      return assertNever(item);
  }
}
