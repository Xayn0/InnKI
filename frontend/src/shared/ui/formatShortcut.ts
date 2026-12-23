/**
 * Turns a platform-neutral shortcut ("Mod+Shift+Z") into the keys to display.
 * "Mod" is Command on Apple devices and Ctrl elsewhere.
 */
import { isApplePlatform } from '@/shared/lib/platform';

const APPLE_KEYS: Record<string, string> = { Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧' };
const OTHER_KEYS: Record<string, string> = { Mod: 'Ctrl' };

export function formatShortcut(shortcut: string, apple = isApplePlatform()): string {
  const names = apple ? APPLE_KEYS : OTHER_KEYS;
  return (
    shortcut
      // Not at the end, where the plus is a key itself: "Mod++".
      .split(/\+(?!$)/)
      .map((key) => names[key] ?? key)
      .join(apple ? '' : '+')
  );
}
