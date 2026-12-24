/**
 * Which pages of this browser are still open. Each of them holds a lock (Web Locks) that the browser
 * takes back when the page is gone, also after a crash. What an open page has noted down is its own
 * business: it is still going to save it, or to take it back.
 */
import { PAGE_ID } from './pageId';

const PREFIX = 'innki.page.';

/** Call it once, when the app starts. */
export function holdPageOpen(): void {
  const untilClosed = () => new Promise<void>(() => {});
  navigator.locks?.request(PREFIX + PAGE_ID, untilClosed).catch(() => {});
}

/** The ids of the open pages apart from this one. Empty in browsers that cannot tell. */
export async function otherOpenPages(): Promise<Set<string>> {
  try {
    const { held = [] } = (await navigator.locks?.query()) ?? {};
    const names = held.map(({ name = '' }) => name).filter((name) => name.startsWith(PREFIX));
    return new Set(names.map((name) => name.slice(PREFIX.length)).filter((id) => id !== PAGE_ID));
  } catch {
    return new Set();
  }
}
