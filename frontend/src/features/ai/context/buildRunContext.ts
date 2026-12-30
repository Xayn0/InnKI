import type { CanvasHandle, Rect, SnapshotRegionTag } from '@/features/canvas';
import { nextTask } from '@/shared/lib/nextTask';
import { truncate } from '@/shared/lib/truncate';
import { readPage } from '../page/readPage';
import type { PendingProposal } from '../proposals/PendingProposal';
import { LIMITS, type AnswerStyle, type CanvasContext } from '../protocol';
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
  const maxSide = legibleSide(scene);
  const waiting = pendingRegions(pending, scene);
  const page = readPage(
    scene,
    selection,
    maxSide,
    waiting.map(({ bounds }) => bounds),
  );
  const found = withPending(page.regions, waiting);
  const plan = planImages(found, viewport, maxSide, scope);
  const regionTags: SnapshotRegionTag[] = found.flatMap<SnapshotRegionTag>((region) => {
    if (region.id.startsWith('frame-')) {
      return [{ id: region.id, bounds: region.bounds, kind: 'frame' }];
    }
    if (region.id.startsWith('ai-')) {
      return [{ id: region.id, bounds: region.bounds, kind: 'ai' }];
    }
    if (region.id.startsWith('ink-')) {
      return [{ id: region.id, bounds: region.bounds, kind: 'ink' }];
    }
    return [];
  });
  const render = (area: Rect) =>
    canvas.renderSnapshot(area, { maxSidePx: IMAGE_SIDE, showRuler: true, regionTags });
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
  const sections = describeSections(page.sections, regions, snapshots);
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
