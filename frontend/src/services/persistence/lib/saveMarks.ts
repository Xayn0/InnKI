import type { DocumentContent, SaveMark } from '../types';
import { PAGE_ID } from './pageId';

const MAX_MARKS = 40;

let lastCount = 0;

export function nextSaveMark(): SaveMark {
  lastCount += 1;
  return { page: PAGE_ID, count: lastCount };
}

export function includesSave({ saves }: Pick<DocumentContent, 'saves'>, mark: SaveMark): boolean {
  return saves?.some(({ page, count }) => page === mark.page && count >= mark.count) ?? false;
}

export function keepSaveMarks(content: DocumentContent, stored: DocumentContent): DocumentContent {
  const own = content.saves ?? [];
  const others = (stored.saves ?? []).filter(({ page }) => !own.some((mark) => mark.page === page));
  const saves = [...others, ...own].slice(-MAX_MARKS);
  return saves.length > 0 ? { ...content, saves } : content;
}
