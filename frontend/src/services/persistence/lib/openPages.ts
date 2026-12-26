import { PAGE_ID } from './pageId';

const PREFIX = 'innki.page.';

export function holdPageOpen(): void {
  const untilClosed = () => new Promise<void>(() => {});
  navigator.locks?.request(PREFIX + PAGE_ID, untilClosed).catch(() => {});
}

export async function otherOpenPages(): Promise<Set<string>> {
  try {
    const { held = [] } = (await navigator.locks?.query()) ?? {};
    const names = held.map(({ name = '' }) => name).filter((name) => name.startsWith(PREFIX));
    return new Set(names.map((name) => name.slice(PREFIX.length)).filter((id) => id !== PAGE_ID));
  } catch {
    return new Set();
  }
}
