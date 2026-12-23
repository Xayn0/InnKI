/** The source text of an element for the AI, which sees blocks only as labeled boxes. */
import { blockSource } from '@/features/blocks';
import type { BlockData, CanvasElement } from '@/features/canvas/model/types';
import { assertNever } from '@/shared/lib/assert';
import { truncate } from '@/shared/lib/truncate';
import { LIMITS } from '../protocol';

/** Undefined when there is no text and the AI has to look at the image. */
export function describeElement(element: CanvasElement): string | undefined {
  switch (element.type) {
    case 'block':
      return describeBlock(element.data);
    case 'text':
      return truncate(element.text, LIMITS.regionText);
    case 'annotation':
      return element.note ? `${element.style}: ${element.note}` : element.style;
    case 'stroke':
    case 'image':
    case 'pdf-page':
      return undefined;
    default:
      return assertNever(element);
  }
}

export function describeBlock(data: BlockData): string {
  return truncate(blockSource(data), LIMITS.regionText);
}
