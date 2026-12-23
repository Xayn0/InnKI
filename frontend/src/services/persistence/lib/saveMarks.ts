/**
 * Marks that say which saves a stored document includes. When a page closes or the connection drops
 * during a save, nobody hears whether it arrived. The mark is written along with the content, so
 * whoever loads the document next can tell. Without it, a stroke that was saved and then erased on
 * another device would look like a stroke that never arrived.
 */
import type { DocumentContent, SaveMark } from '../types';
import { PAGE_ID } from './pageId';

/** One mark per page that saved the document. Only the latest pages can still be unsure. */
const MAX_MARKS = 40;

let lastCount = 0;

/** A mark for one save. The saves of a page are numbered, so a later one implies the earlier ones. */
export function nextSaveMark(): SaveMark {
  lastCount += 1;
  return { page: PAGE_ID, count: lastCount };
}

export function includesSave({ saves }: Pick<DocumentContent, 'saves'>, mark: SaveMark): boolean {
  return saves?.some(({ page, count }) => page === mark.page && count >= mark.count) ?? false;
}

/** `content` with the marks of the stored version that it is about to replace. */
export function keepSaveMarks(content: DocumentContent, stored: DocumentContent): DocumentContent {
  const own = content.saves ?? [];
  const others = (stored.saves ?? []).filter(({ page }) => !own.some((mark) => mark.page === page));
  const saves = [...others, ...own].slice(-MAX_MARKS);
  return saves.length > 0 ? { ...content, saves } : content;
}
