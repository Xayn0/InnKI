/** Reads JSON from outside. What comes out has any shape, so the readers check every field they use. */
import { strFromU8 } from 'fflate';
import type { ArchiveLimits } from './limits';
import { ArchiveError } from './safeZip';

export function readJson(bytes: Uint8Array, { maxJsonDepth }: ArchiveLimits): unknown {
  const text = strFromU8(bytes);
  requireShallow(text, maxJsonDepth);
  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new ArchiveError('This file is damaged and cannot be opened.', { cause });
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Before parsing, because code that walks through thousands of levels runs out of stack. */
function requireShallow(text: string, maxDepth: number): void {
  let depth = 0;
  let isInString = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (isInString) {
      // What follows a backslash does not end the string.
      if (character === '\\') index += 1;
      else if (character === '"') isInString = false;
    } else if (character === '"') {
      isInString = true;
    } else if (character === '{' || character === '[') {
      depth += 1;
      if (depth > maxDepth) {
        throw new ArchiveError('This file is nested too deeply and cannot be opened.');
      }
    } else if (character === '}' || character === ']') {
      depth -= 1;
    }
  }
}
