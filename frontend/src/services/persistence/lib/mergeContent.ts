import type { CanvasElement, SceneData } from '@/features/canvas/model/types';
import type { DocumentContent, StoredChatMessage } from '../types';
import { isSameButMoved, placeBelow } from './bothVersions';
import { deepEqual } from './deepEqual';

export function mergeContent(
  seen: DocumentContent,
  mine: DocumentContent,
  stored: DocumentContent,
): DocumentContent {
  if (seen === stored) return mine;

  const elements = mergeElements(seen.scene, mine.scene, stored.scene);
  const order = [
    ...new Set([...mine.scene.order, ...stored.scene.order, ...Object.keys(elements)]),
  ];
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
    saves: mine.saves,
  };
}

function mergeElements(
  { elements: seen }: SceneData,
  { elements: mine }: SceneData,
  { elements: stored }: SceneData,
): SceneData['elements'] {
  const merged = mergeById(seen, mine, stored);
  const conflicts: CanvasElement[] = [];
  for (const [id, theirs] of Object.entries(stored)) {
    const own = mine[id];
    if (deepEqual(own, seen[id]) || deepEqual(theirs, seen[id])) continue;
    if (!own) merged[id] = theirs;
    else if (!isSameButMoved(own, theirs)) conflicts.push(theirs);
  }
  for (const copy of placeBelow(conflicts)) merged[copy.id] ??= copy;
  return merged;
}

function mergeById<T>(
  seen: Record<string, T>,
  mine: Record<string, T>,
  stored: Record<string, T>,
): Record<string, T> {
  const merged: Record<string, T> = {};
  for (const id of new Set([...Object.keys(mine), ...Object.keys(stored)])) {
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
