import { BLOCK_WIDTHS } from '@/features/blocks';
import { pickElements, type BlockData, type ElementId, type Rect } from '@/features/canvas';
import { assertNever } from '@/shared/lib/assert';
import type { RunContext } from '../context/buildRunContext';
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
  isExplicitSubBox,
  placeInside,
  letterAt,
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
import { scaleFor, surroundingWritingHeight, writingStrokesOf } from './handwritingNear';
import { enclosingInterior } from './innerBox';
import { letterOf, materializeMove } from './moveProposal';
import { findOriginal, pendingAmong, removableElements, targetOf } from './originals';
import { findPagePlace, strokesOf } from './pagePlace';
import { changesAnyOf, type PendingProposal, type TargetElement } from './PendingProposal';
import { placeMark } from './placeMark';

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
  const frameInside =
    placement === 'inside'
      ? (insideArea(anchor, context, before.scene, exceptIds) ?? undefined)
      : placement === 'auto' && replacing?.area
        ? (enclosingInterior(replacing.area, exceptIds, before.scene) ?? undefined)
        : undefined;
  const fillFree =
    !frameInside && size === 'fill' ? freeRoomFor(anchor, context, before, exceptIds) : undefined;
  const fitInside = frameInside ?? fillFree;
  const explicitCell = placement === 'inside' && isExplicitSubBox(anchor, context, before.scene);
  const surroundingLetter =
    frameInside && !explicitCell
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
  const position = fitInside
    ? placeInside(result.size, fitInside, cleared.pending, surroundings.scene)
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
  const block = scene.elements[blockId];
  if (block?.type !== 'block') {
    const anchor = { regionId: blockId };
    const content: NewContent = { id, style: 'typed', anchor, placement: 'auto' };
    return addNew(content, { kind: 'markdown', markdown, title }, workplace);
  }

  const data: BlockData = { kind: 'markdown', markdown, title: title ?? block.data.title };
  const hint = block.width / (block.scale ?? 1) > BLOCK_WIDTHS.medium ? 'wide' : 'medium';
  const before = lookAround();
  const letter = letterAt({ anchor: block, strokes: strokesOf(scene) }, before);
  const room = roomFor(before);
  const { size, scale } = await sizeTyped(data, hint, scaleFor(letter), room, writers);

  const surroundings = lookAround();
  const current = surroundings.scene.elements[blockId];
  const position = current ? findRoomInPlaceOf(current, [blockId], size, surroundings) : block;
  const { x, y } = current ?? block;
  return {
    proposal: {
      id,
      kind: 'edit',
      blockId,
      data,
      size,
      scale,
      offset: { x: position.x - x, y: position.y - y },
      replacement: newBlock(data, size, scale, position),
    },
    takesBack: [],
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
  const target = targetOf(elements);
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
  const elementIds = removableElements(regionIds, context, scene, earlier).map(
    (element) => element.id,
  );
  if (earlier.length === 0 && elementIds.length === 0) return null;
  return {
    proposal: elementIds.length > 0 ? { id, kind: 'erase', elementIds } : null,
    takesBack: earlier.map((proposal) => proposal.id),
  };
}
