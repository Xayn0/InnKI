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
import { isAnswerVisible } from './runBridge';
import { acceptPending, undecidedDocument } from './pendingChanges';

const MIN_VISIBLE = 0.95;

const MIN_ZOOM = 0.5;
const MAX_TOAST_LENGTH = 240;

const LONG_TOAST_MS = 12_000;

const MAX_REMARK_LENGTH = 160;

export interface PlacedResult {
  area: Rect;

  anchor: Rect | null;
}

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

    action: {
      label: 'Show',
      onClick: () => getCanvas(canvas.documentId)?.revealRect(view),
    },
  });
}

function chooseArea(canvas: CanvasHandle, results: readonly PlacedResult[]): Rect | null {
  const [first] = results;
  if (!first) return null;
  const withAnchor = ({ area, anchor }: PlacedResult) => (anchor ? [area, anchor] : [area]);
  const choices = [rectUnion(results.flatMap(withAnchor)), rectUnion(withAnchor(first))];
  return choices.find((area) => area !== null && isReadable(canvas, area)) ?? first.area;
}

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

  threadId: string;
  answer: AssistantMessage;
}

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
