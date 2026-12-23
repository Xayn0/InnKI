/** Turns the sections of a new document into a scene: one block below the other. Pure. */
import { nanoid } from 'nanoid';
import {
  createEmptyScene,
  type BlockData,
  type BlockElement,
  type SceneData,
  type Size,
} from '@/features/canvas/model/types';

/** Enough room to add a line by hand between two sections. */
const SECTION_GAP = 48;

export interface MeasuredSection {
  data: BlockData;
  size: Size;
}

export function layoutSections(sections: readonly MeasuredSection[]): SceneData {
  const createdAt = Date.now();
  let y = 0;
  const blocks = sections.map(({ data, size }): BlockElement => {
    const block: BlockElement = {
      id: nanoid(),
      type: 'block',
      author: 'ai',
      createdAt,
      x: 0,
      y,
      ...size,
      data,
    };
    y += size.height + SECTION_GAP;
    return block;
  });
  return {
    ...createEmptyScene(),
    elements: Object.fromEntries(blocks.map((block) => [block.id, block])),
    order: blocks.map((block) => block.id),
  };
}
