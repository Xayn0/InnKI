/** Reads a complete result set. The API silently cuts every response off at 1000 rows. */
import { unwrap } from './errors';

const PAGE_SIZE = 1000;

type PageResponse<T> = PromiseLike<Parameters<typeof unwrap<T[]>>[0]>;

/** `fetchPage` must use a stable sort order, or rows can be skipped between pages. */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PageResponse<T>,
): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const page = unwrap(await fetchPage(rows.length, rows.length + PAGE_SIZE - 1));
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}
