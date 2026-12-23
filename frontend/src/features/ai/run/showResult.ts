/** Makes sure the user notices results: on the canvas, and in the chat. */
import { getCanvas, intersection, rectArea, type CanvasHandle, type Rect } from '@/features/canvas';
import { toast } from '@/shared/ui';
import type { AssistantMessage } from '../state/thread';
import { isAnswerVisible } from './answerViews';

/** Content counts as seen when at least this share of it is on screen. */
const MIN_VISIBLE = 0.95;
const MAX_TOAST_LENGTH = 240;
/** Up to this length, the text next to changes on the canvas only sums them up. */
const MAX_SUMMARY_LENGTH = 160;

/** Brings a new change into view. While the user is busy, it only offers to. */
export function showOnCanvas(canvas: CanvasHandle, area: Rect, isUserBusy: boolean): void {
  if (isOnScreen(canvas, area)) return;
  if (!isUserBusy) {
    canvas.revealRect(area);
    return;
  }
  toast.info('The result is outside the visible area', {
    id: `assistant-offscreen-${canvas.documentId}`,
    // The view may have been replaced since, for example by switching tabs.
    action: {
      label: 'Show',
      onClick: () => getCanvas(canvas.documentId)?.revealRect(area),
    },
  });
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
  { failure, text, changeCount }: AssistantMessage,
): void {
  if (isAnswerVisible(documentId)) return;
  const id = `assistant-answer-${documentId}`;
  const isOnlySummary = changeCount > 0 && text.length <= MAX_SUMMARY_LENGTH;
  if (failure) {
    toast.error('The assistant could not finish', { id, description: failure.message });
  } else if (text && !isOnlySummary) {
    const description = shorten(text);
    toast.info('The assistant answered in the chat', { id, description, duration: 12_000 });
  } else if (changeCount > 0 && !getCanvas(documentId)) {
    toast.info(`The result is ready in “${documentTitle}”`, { id });
  }
}

function shorten(text: string): string {
  return text.length > MAX_TOAST_LENGTH ? `${text.slice(0, MAX_TOAST_LENGTH).trimEnd()}…` : text;
}
