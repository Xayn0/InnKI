/** Makes sure the user notices results: on the canvas, and in the chat. */
import {
  getCanvas,
  intersection,
  rectArea,
  rectUnion,
  type CanvasHandle,
  type Rect,
} from '@/features/canvas';
import { truncate } from '@/shared/lib/truncate';
import { toast } from '@/shared/ui';
import type { AssistantMessage } from '../state/thread';
import { isAnswerVisible } from './answerViews';

/** Content counts as seen when at least this share of it is on screen. */
const MIN_VISIBLE = 0.95;
/** Zoomed out farther than this, handwriting and formulas are hard to read. */
const MIN_ZOOM = 0.5;
const MAX_TOAST_LENGTH = 240;
/** Up to this length, the text next to changes on the canvas only sums them up. */
const MAX_SUMMARY_LENGTH = 160;

export interface PlacedResult {
  area: Rect;
  /** The work it belongs to. */
  anchor: Rect | null;
}

/** Brings the results of a run into view. While the user is busy, it only offers to. */
export function showOnCanvas(
  canvas: CanvasHandle,
  results: readonly PlacedResult[],
  isUserBusy: boolean,
): void {
  if (results.every(({ area }) => isOnScreen(canvas, area))) return;
  const view = chooseArea(canvas, results);
  if (!view) return;
  if (!isUserBusy) {
    canvas.revealRect(view);
    return;
  }
  toast.info('The result is outside the visible area', {
    id: `assistant-offscreen-${canvas.documentId}`,
    // The view may have been replaced since, for example by switching tabs.
    action: {
      label: 'Show',
      onClick: () => getCanvas(canvas.documentId)?.revealRect(view),
    },
  });
}

/** All results with the work they belong to, so that both can be compared, or as much as fits. */
function chooseArea(canvas: CanvasHandle, results: readonly PlacedResult[]): Rect | null {
  const [first] = results;
  if (!first) return null;
  const withAnchor = ({ area, anchor }: PlacedResult) => (anchor ? [area, anchor] : [area]);
  const choices = [rectUnion(results.flatMap(withAnchor)), rectUnion(withAnchor(first))];
  return choices.find((area) => area !== null && isReadable(canvas, area)) ?? first.area;
}

/** Whether an area can be shown without zooming out too far, or farther than the user already has. */
function isReadable(canvas: CanvasHandle, area: Rect): boolean {
  const visible = canvas.getReadableWorldRect();
  const zoom = canvas.getZoom();
  const shrink = Math.min(1, visible.width / area.width, visible.height / area.height);
  return zoom * shrink >= Math.min(zoom, MIN_ZOOM);
}

function isOnScreen(canvas: CanvasHandle, area: Rect): boolean {
  const visible = intersection(area, canvas.getReadableWorldRect());
  return visible !== null && rectArea(visible) >= MIN_VISIBLE * rectArea(area);
}

/**
 * Announces a finished answer that would otherwise go unnoticed, because the panel is closed or
 * the user has moved on to another document.
 */
export function announceAnswer(
  documentId: string,
  documentTitle: string,
  answer: AssistantMessage,
): void {
  if (isAnswerVisible(documentId)) return;
  const { text, changeCount } = answer;
  const id = `assistant-answer-${documentId}`;
  const isOnlySummary = changeCount > 0 && text.length <= MAX_SUMMARY_LENGTH;
  if (answer.status === 'failed') {
    const { message } = answer.failure;
    toast.error('The assistant could not finish', { id, description: message });
  } else if (text && !isOnlySummary) {
    const description = shorten(text);
    toast.info('The assistant answered in the chat', { id, description, duration: 12_000 });
  } else if (changeCount > 0 && !getCanvas(documentId)) {
    toast.info(`The result is ready in “${documentTitle}”`, { id });
  }
}

function shorten(text: string): string {
  return text.length > MAX_TOAST_LENGTH ? `${truncate(text, MAX_TOAST_LENGTH).trimEnd()}…` : text;
}
