/**
 * Matches keyboard events against shortcuts written like "Mod+Shift+Z", the notation the `Kbd`
 * component displays. "Mod" is Command on Apple devices and Ctrl elsewhere.
 */
import { isApplePlatform } from './platform';

/** Physical keys of the punctuation used in shortcuts, named after the US layout. */
const PUNCTUATION_CODES: Record<string, string> = { ',': 'Comma', '.': 'Period' };

export function matchesShortcut(
  event: KeyboardEvent,
  shortcut: string,
  apple = isApplePlatform(),
): boolean {
  const parts = shortcut.split('+');
  const key = parts.at(-1) ?? '';
  const mod = parts.includes('Mod');

  return (
    event.metaKey === (mod && apple) &&
    event.ctrlKey === (parts.includes('Ctrl') || (mod && !apple)) &&
    event.altKey === parts.includes('Alt') &&
    event.shiftKey === parts.includes('Shift') &&
    matchesKey(event, key)
  );
}

function matchesKey(event: KeyboardEvent, key: string): boolean {
  if (event.key.toLowerCase() === key.toLowerCase()) return true;
  // Option on a Mac turns letters into symbols ("n" becomes a dead key), so compare the physical
  // key there. Without Alt the typed character decides, which respects non-US layouts.
  return event.altKey && event.code === (PUNCTUATION_CODES[key] ?? `Key${key.toUpperCase()}`);
}

/** Whether the event comes from a place where the user types text. */
export function isTyping(event: KeyboardEvent): boolean {
  const { target } = event;
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches('input, textarea, select'))
  );
}
