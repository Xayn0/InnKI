/** Turns the sections of a new document into a scene: one section below the other. Pure. */
import { nanoid } from 'nanoid';
import {
  createEmptyScene,
  type BlockData,
  type BlockElement,
  type CanvasElement,
  type SceneData,
  type Size,
  type StrokeElement,
} from '@/features/canvas/model/types';
import { assertNever } from '@/shared/lib/assert';

/** Between the first section and the corner of the paper. */
const MARGIN = 48;
/** Enough room to add a line by hand between two sections. */
const SECTION_GAP = 48;

export type MeasuredSection =
  | { kind: 'block'; data: BlockData; size: Size }
  | { kind: 'strokes'; strokes: readonly StrokeElement[]; size: Size };

export function layoutSections(sections: readonly MeasuredSection[]): SceneData {
  const createdAt = Date.now();
  let y = MARGIN;
  const elements: CanvasElement[] = [];

  for (const section of sections) {
    switch (section.kind) {
      case 'block': {
        const block: BlockElement = {
          id: nanoid(),
          type: 'block',
          author: 'ai',
          createdAt,
          x: MARGIN,
          y,
          ...section.size,
          data: section.data,
        };
        elements.push(block);
        break;
      }
      case 'strokes': {
        const groupId = nanoid();
        for (const stroke of section.strokes) {
          elements.push({
            ...stroke,
            x: stroke.x + MARGIN,
            y: stroke.y + y,
            author: 'ai',
            groupId,
          });
        }
        break;
      }
      default:
        assertNever(section);
    }
    y += section.size.height + SECTION_GAP;
  }

  return {
    ...createEmptyScene(),
    elements: Object.fromEntries(elements.map((element) => [element.id, element])),
    order: elements.map((element) => element.id),
  };
}
