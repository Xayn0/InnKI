import { isApplePlatform } from './platform';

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

  return event.altKey && event.code === (PUNCTUATION_CODES[key] ?? `Key${key.toUpperCase()}`);
}

const APPLE_KEYS: Record<string, string> = { Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧' };
const OTHER_KEYS: Record<string, string> = { Mod: 'Ctrl' };

export function formatShortcut(shortcut: string, apple = isApplePlatform()): string {
  const names = apple ? APPLE_KEYS : OTHER_KEYS;
  return shortcut
    .split(/\+(?!$)/)
    .map((key) => names[key] ?? key)
    .join(apple ? '' : '+');
}

export function isTyping(event: KeyboardEvent): boolean {
  const { target } = event;
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches('input, textarea, select'))
  );
}
