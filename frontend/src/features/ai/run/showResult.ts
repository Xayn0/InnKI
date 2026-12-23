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
import { getSession } from '../state/assistantStore';
import type { AssistantMessage } from '../state/thread';
import { openThread } from '../state/threads';
import { isAnswerVisible } from './answerViews';
import { acceptPending, undecidedDocument } from './pendingChanges';

/** Content counts as seen when at least this share of it is on screen. */
const MIN_VISIBLE = 0.95;
/** Zoomed out farther than this, handwriting and formulas are hard to read. */
const MIN_ZOOM = 0.5;
const MAX_TOAST_LENGTH = 240;
/** For notices that have to be read before the user can act on them. */
const LONG_TOAST_MS = 12_000;
/** Up to this length, the text next to changes on the canvas is a remark about them. */
const MAX_REMARK_LENGTH = 160;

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

interface FinishedAnswer {
  documentId: string;
  documentTitle: string;
  /** The conversation that the answer belongs to. */
  threadId: string;
  answer: AssistantMessage;
}

/**
 * Announces a finished answer that would otherwise go unnoticed, because the panel is closed or
 * the user has moved on to another document or conversation.
 */
export function announceAnswer({
  documentId,
  documentTitle,
  threadId,
  answer,
}: FinishedAnswer): void {
  const isOpen = getSession(documentId).threadId === threadId;
  if (isOpen && isAnswerVisible(documentId)) return;
  const { text, changeCount, documentCount } = answer;
  const id = `assistant-answer-${documentId}`;
  // Next to a result, the model only says what the user has to know, such as a mistake that it left
  // in while cleaning up.
  const isRemark =
    changeCount + documentCount > 0 && text !== '' && text.length <= MAX_REMARK_LENGTH;
  const document = undecidedDocument(documentId);
  if (answer.status === 'failed') {
    const { message } = answer.failure;
    toast.error('The question could not be answered', { id, description: message });
  } else if (documentCount > 0 && document) {
    toast.info(`New draft: “${document.title}”`, {
      id,
      description: text ? shorten(text) : 'Open the chat to read it first.',
      action: { label: 'Create', onClick: () => void acceptPending(documentId, document.id) },
      duration: LONG_TOAST_MS,
    });
  } else if (text && !isRemark) {
    const description = shorten(text);
    const open = { label: 'Open', onClick: () => openThread(documentId, threadId) };
    toast.info(isOpen ? 'The answer is in the chat' : 'Answered in another conversation', {
      id,
      description,
      duration: LONG_TOAST_MS,
      action: isOpen ? undefined : open,
    });
  } else if (changeCount > 0 && !getCanvas(documentId)) {
    toast.info(`The result is ready in “${documentTitle}”`, { id, description: text });
  } else if (isRemark) {
    toast.info(text, { id, duration: LONG_TOAST_MS });
  }
}

function shorten(text: string): string {
  return text.length > MAX_TOAST_LENGTH ? `${truncate(text, MAX_TOAST_LENGTH).trimEnd()}…` : text;
}
