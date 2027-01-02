import {
  inflateRect,
  pickElements,
  rectContainsRect,
  rectUnion,
  type CanvasHandle,
  type Rect,
  type SnapshotRegionTag,
} from '@/features/canvas';
import { nextTask } from '@/shared/lib/nextTask';
import { truncate } from '@/shared/lib/truncate';
import { readPage } from '../page/readPage';
import type { PendingProposal } from '../proposals/PendingProposal';
import {
  LIMITS,
  type AnswerStyle,
  type CanvasContext,
  type ContextRegionKind,
  type GridInfo,
} from '../protocol';
import { assignAliases } from './assignAliases';
import { capture, toWireImage } from './capture';
import { describeSections } from './describeSections';
import type { CanvasRegion } from './findRegions';
import { pendingRegions, withPending } from './pendingRegions';
import { toNearestPixels, toVisiblePixels, type PixelMapping } from './pixelMapping';
import { IMAGE_SIDE, legibleSide, planImages } from './planImages';
import { readPdfText } from './readPdfText';

export interface ShownRegion extends CanvasRegion {
  image: number;
}

export type ShownSection = Pick<ShownRegion, 'elementIds' | 'bounds' | 'image'>;

export interface RunContext {
  canvas: CanvasContext;

  images: readonly PixelMapping[];
  regions: ReadonlyMap<string, ShownRegion>;
  sections: ReadonlyMap<string, ShownSection>;
  answerStyle: AnswerStyle;
}

export interface RunSettings {
  scope: CanvasContext['scope'];
  answerStyle: AnswerStyle;

  pending: readonly PendingProposal[];
}

const INNER_GRID_TAG_KINDS: ReadonlySet<ContextRegionKind> = new Set([
  'ink',
  'ai',
  'text',
  'annotation',
]);

export async function buildRunContext(
  canvas: CanvasHandle,
  documentTitle: string,
  { scope: chosenScope, answerStyle, pending }: RunSettings,
  signal?: AbortSignal,
): Promise<RunContext> {
  const scene = canvas.getScene();
  const selection = canvas.getSelection();
  const viewport = canvas.getViewportWorldRect();

  await nextTask();

  const scope = selection.length > 0 ? 'visible' : chosenScope;
  const selectedBounds = selection.length > 0 ? rectUnion(pickElements(scene, selection)) : null;
  const maxSide = legibleSide(
    scene,
    scope === 'document' ? undefined : (selectedBounds ?? viewport),
  );
  const waiting = pendingRegions(pending, scene);
  const page = readPage(
    scene,
    selection,
    maxSide,
    waiting.map(({ bounds }) => bounds),
  );
  const deduplicated = withPending(page.regions, waiting);
  const { regions: found, aliasOf } = assignAliases(deduplicated);
  const plan = planImages(found, viewport, maxSide, scope);

  const tagsForImage = (imageIndex: number): SnapshotRegionTag[] => {
    const onImage = found.filter((region) => plan.imageOf.get(region) === imageIndex);
    const grids = onImage.filter(
      (region) => region.grid !== undefined && region.grid.rows <= 5 && region.grid.cols <= 5,
    );
    return onImage.flatMap((region): SnapshotRegionTag[] => {
      if (
        region.grid === undefined &&
        INNER_GRID_TAG_KINDS.has(region.kind) &&
        grids.some(
          (board) =>
            board !== region && rectContainsRect(inflateRect(board.bounds, 16), region.bounds),
        )
      ) {
        return [];
      }
      const kind: SnapshotRegionTag['kind'] =
        region.proposalId !== undefined ? 'pending' : region.kind;
      return [{ id: region.id, bounds: region.bounds, kind }];
    });
  };

  const render = (area: Rect, imageIndex: number) =>
    canvas.renderSnapshot(area, {
      maxSidePx: IMAGE_SIDE,
      showRuler: true,
      regionTags: tagsForImage(imageIndex),
    });
  const [snapshots, pdfText] = await Promise.all([
    capture(render, plan.images, signal),
    readPdfText(scene, plan.images[0] ?? viewport, scope),
  ]);

  const shown = found
    .flatMap((region) => {
      const image = plan.imageOf.get(region) ?? 0;
      const mapping = snapshots[image];
      const rect = mapping && locate(region, mapping, plan.imageOf.has(region));
      return rect ? [{ region: { ...region, image }, rect }] : [];
    })
    .toSorted((a, b) => a.region.image - b.region.image)
    .slice(0, LIMITS.regions);

  const [snapshot, ...moreSnapshots] = snapshots.map(toWireImage);
  if (!snapshot) throw new Error('A plan always has a first image.');
  const regions = new Map(shown.map(({ region }) => [region.id, region]));
  const sections = describeSections(page.sections, regions, snapshots, aliasOf);
  return {
    images: snapshots,
    answerStyle,
    regions,
    sections: new Map(sections.map(({ target, section }) => [section.id, target])),
    canvas: {
      documentTitle: truncate(documentTitle, LIMITS.title) || 'Untitled',
      focus: plan.focus,
      scope,
      snapshot,
      moreSnapshots,
      isComplete:
        plan.isComplete && snapshots.length === plan.images.length && shown.length === found.length,
      regions: shown.map(({ region, rect }) => ({
        id: region.id,
        kind: region.kind,
        image: region.image,
        rect,
        selected: region.selected,
        pending: region.proposalId === undefined ? undefined : true,
        content: region.content,
        colors: region.colors,
        author: region.author,
        grid: pixelGrid(region, snapshots[region.image]),
      })),
      sections: sections.map(({ section }) => section),
      pdfText,
    },
  };
}

function locate(region: CanvasRegion, mapping: PixelMapping, isShown: boolean) {
  const visible = isShown ? toVisiblePixels(mapping, region.bounds) : null;
  if (visible) return visible;
  return region.proposalId === undefined ? null : toNearestPixels(mapping, region.bounds);
}

function pixelGrid(region: ShownRegion, mapping: PixelMapping | undefined): GridInfo | undefined {
  const { grid } = region;
  if (!grid || !mapping) return undefined;
  const scaleX = mapping.widthPx / mapping.worldRect.width;
  const scaleY = mapping.heightPx / mapping.worldRect.height;
  const colEdges = grid.colEdges.map((x) => Math.round((x - mapping.worldRect.x) * scaleX));
  const rowEdges = grid.rowEdges.map((y) => Math.round((y - mapping.worldRect.y) * scaleY));
  const validEdges = (edges: number[], count: number, max: number) =>
    edges.length === count + 1 &&
    edges.every(
      (value, index) =>
        value >= -16 && value <= max + 16 && (index === 0 || value > edges[index - 1]!),
    );
  return {
    rows: grid.rows,
    cols: grid.cols,
    ...(validEdges(colEdges, grid.cols, mapping.widthPx) ? { colEdges } : {}),
    ...(validEdges(rowEdges, grid.rows, mapping.heightPx) ? { rowEdges } : {}),
  };
}
