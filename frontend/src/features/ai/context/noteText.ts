/** The text of a note: what is typed on it, and the words of its PDF pages. */
import { blockSource } from '@/features/blocks';
import {
  inReadingOrder,
  sceneElements,
  type CanvasElement,
  type Rect,
  type SceneData,
} from '@/features/canvas';
import { truncate } from '@/shared/lib/truncate';
import { readPdfText } from './readPdfText';

const GAP = '\n\n';
const CUT = '\n[...]\n';

export interface NoteText {
  content: string;
  isComplete: boolean;
}

/** At most `max` characters. The pages of a PDF that are in `lastView` come first. */
export async function readNoteText(
  scene: SceneData,
  lastView: Rect | null,
  max: number,
): Promise<NoteText> {
  const typed = typedText(scene);
  const room = max - typed.length - GAP.length;
  if (room <= 0) return { content: keepBothEnds(typed, max), isComplete: typed.length <= max };
  const pages = (await readPdfText(scene, lastView, 'document', room)) ?? '';
  return {
    content: [typed, pages].filter(Boolean).join(GAP),
    isComplete: pages.length < room,
  };
}

/** Blocks and typed text in reading order, formulas as LaTeX. */
export function typedText(scene: SceneData): string {
  const texts = sceneElements(scene).flatMap((element) => {
    const text = textOf(element);
    return text ? [{ text, bounds: element }] : [];
  });
  return inReadingOrder(texts)
    .map(({ text }) => text)
    .join(GAP);
}

function textOf(element: CanvasElement): string {
  if (element.type === 'text') return element.text;
  if (element.type !== 'block') return '';
  const { title } = element.data;
  const source = blockSource(element.data);
  return title ? `${title}\n${source}` : source;
}

/** Definitions are at the start, and what the user worked on last is at the end. */
export function keepBothEnds(text: string, max: number): string {
  if (text.length <= max) return text;
  const half = Math.floor((max - CUT.length) / 2);
  // As in truncate: half of an emoji or a math letter is not valid Unicode.
  const end = text.slice(-half).replace(/^[\uDC00-\uDFFF]/, '');
  return `${truncate(text, half)}${CUT}${end}`;
}
