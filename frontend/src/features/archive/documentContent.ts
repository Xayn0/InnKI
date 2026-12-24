/**
 * The content of a document on its way into an archive and out of it. In both directions, only the fields
 * that we know go along, and files can get other ids.
 */
import { readScene, type Camera } from '@/features/canvas';
import type { DocumentContent, StoredChatMessage } from '@/services/persistence';
import type { ArchiveLimits } from './limits';
import { isRecord } from './readJson';
import { ArchiveError } from './safeZip';

/** The valid parts of a content. The marks of its saves only matter where it is stored, so they stay there. */
export function readContent(value: unknown): DocumentContent {
  const { scene, camera, thread } = isRecord(value) ? value : {};
  return {
    scene: readScene(scene),
    camera: readCamera(camera),
    thread: Array.isArray(thread) ? thread.flatMap((message) => readMessage(message) ?? []) : [],
  };
}

/** The same for a content from outside, which may be too much for the app. */
export function readForeignContent(value: unknown, limits: ArchiveLimits): DocumentContent {
  if (!isRecord(value) || !isRecord(value.scene)) {
    throw new ArchiveError('A document in this file is damaged and cannot be opened.');
  }
  requireSmallScene(value.scene, limits);
  requireSmallThread(value.thread, limits);
  return readContent(value);
}

/** The same content with other ids for its pictures and PDF pages. */
export function replaceFileIds(
  content: DocumentContent,
  newIdOf: (fileId: string) => string,
): DocumentContent {
  const elements = Object.fromEntries(
    Object.entries(content.scene.elements).map(([id, element]) => [
      id,
      'assetId' in element ? { ...element, assetId: newIdOf(element.assetId) } : element,
    ]),
  );
  return { ...content, scene: { ...content.scene, elements } };
}

function requireSmallScene(scene: Record<string, unknown>, limits: ArchiveLimits): void {
  const elements = isRecord(scene.elements) ? Object.values(scene.elements) : [];
  if (elements.length > limits.maxElementsPerDocument) {
    throw new ArchiveError('A document in this file has too many items to open.');
  }
  const strokeSizes = elements.map(countPoints);
  const total = strokeSizes.reduce((sum, points) => sum + points, 0);
  if (
    total > limits.maxTotalStrokePoints ||
    strokeSizes.some((points) => points > limits.maxPointsPerStroke)
  ) {
    throw new ArchiveError('A document in this file has too many stroke points to open.');
  }
}

/** Each point of a stroke has three numbers. */
function countPoints(element: unknown): number {
  if (!isRecord(element) || element.type !== 'stroke' || !Array.isArray(element.points)) return 0;
  return element.points.length / 3;
}

function requireSmallThread(thread: unknown, limits: ArchiveLimits): void {
  const messages: unknown[] = Array.isArray(thread) ? thread : [];
  if (messages.length > limits.maxThreadMessages) {
    throw new ArchiveError('A document in this file has too many conversation messages to open.');
  }
  const isTooLong = (message: unknown) =>
    isRecord(message) &&
    typeof message.text === 'string' &&
    message.text.length > limits.maxMessageChars;
  if (messages.some(isTooLong)) {
    throw new ArchiveError('A conversation message in this file is too large to open.');
  }
}

function readCamera(value: unknown): Camera | null {
  if (!isRecord(value)) return null;
  const { x, y, zoom } = value;
  return isNumber(x) && isNumber(y) && isNumber(zoom) && zoom > 0 ? { x, y, zoom } : null;
}

function readMessage(value: unknown): StoredChatMessage | null {
  if (!isRecord(value)) return null;
  const { id, role, text, createdAt, threadId } = value;
  if (
    typeof id !== 'string' ||
    (role !== 'user' && role !== 'assistant') ||
    typeof text !== 'string' ||
    typeof createdAt !== 'string'
  ) {
    return null;
  }
  const message: StoredChatMessage = { id, role, text, createdAt };
  if (threadId === undefined) return message;
  return typeof threadId === 'string' ? { ...message, threadId } : null;
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
