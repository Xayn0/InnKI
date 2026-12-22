/**
 * Three-way merge of a document, used when it was changed somewhere else (another tab or device)
 * since this client last saw it. It works per element and per chat message: what this client
 * changed wins, and everything else is taken from the stored version.
 */
import type { DocumentContent, StoredChatMessage } from '../types';
import { deepEqual } from './deepEqual';

/**
 * @param seen   what this client last loaded or saved
 * @param mine   what this client wants to save now
 * @param stored what is currently stored
 */
export function mergeContent(
  seen: DocumentContent,
  mine: DocumentContent,
  stored: DocumentContent,
): DocumentContent {
  if (seen === stored) return mine;

  const elements = mergeById(seen.scene.elements, mine.scene.elements, stored.scene.elements);
  const order = [...new Set([...mine.scene.order, ...stored.scene.order])];
  const paperChanged = mine.scene.paper !== seen.scene.paper;

  return {
    scene: {
      ...mine.scene,
      elements,
      order: order.filter((id) => id in elements),
      paper: paperChanged ? mine.scene.paper : stored.scene.paper,
    },
    camera: mine.camera,
    thread: mergeThread(seen.thread, mine.thread, stored.thread),
  };
}

function mergeById<T>(
  seen: Record<string, T>,
  mine: Record<string, T>,
  stored: Record<string, T>,
): Record<string, T> {
  const merged: Record<string, T> = {};
  for (const id of new Set([...Object.keys(mine), ...Object.keys(stored)])) {
    // A missing entry is a value too: it means "deleted" or "not created yet".
    const winner = deepEqual(mine[id], seen[id]) ? stored[id] : mine[id];
    if (winner !== undefined) merged[id] = winner;
  }
  return merged;
}

function mergeThread(
  seen: StoredChatMessage[],
  mine: StoredChatMessage[],
  stored: StoredChatMessage[],
): StoredChatMessage[] {
  const merged = mergeById(indexById(seen), indexById(mine), indexById(stored));
  return Object.values(merged).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function indexById(messages: StoredChatMessage[]): Record<string, StoredChatMessage> {
  return Object.fromEntries(messages.map((message) => [message.id, message]));
}
