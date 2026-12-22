import { describe, expect, it } from 'vitest';
import { matchesShortcut } from './shortcut';

const press = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init);

describe('matchesShortcut', () => {
  it('maps Mod to Ctrl, or to Command on Apple devices', () => {
    const ctrlK = press({ key: 'k', ctrlKey: true });
    const commandK = press({ key: 'k', metaKey: true });
    expect(matchesShortcut(ctrlK, 'Mod+K', false)).toBe(true);
    expect(matchesShortcut(commandK, 'Mod+K', false)).toBe(false);
    expect(matchesShortcut(commandK, 'Mod+K', true)).toBe(true);
    expect(matchesShortcut(ctrlK, 'Mod+K', true)).toBe(false);
  });

  it('requires exactly the listed modifiers', () => {
    const event = press({ key: 'P', ctrlKey: true, shiftKey: true });
    expect(matchesShortcut(event, 'Mod+P', false)).toBe(false);
    expect(matchesShortcut(event, 'Mod+Shift+P', false)).toBe(true);
  });

  it('recognizes Option shortcuts on a Mac, where the typed character differs', () => {
    const optionN = press({ key: 'Dead', code: 'KeyN', altKey: true });
    const optionPeriod = press({ key: '≥', code: 'Period', altKey: true });
    expect(matchesShortcut(optionN, 'Alt+N', true)).toBe(true);
    expect(matchesShortcut(optionPeriod, 'Alt+.', true)).toBe(true);
  });

  it('follows the typed character on layouts that move letters', () => {
    const germanZ = press({ key: 'z', code: 'KeyY', ctrlKey: true });
    expect(matchesShortcut(germanZ, 'Mod+Z', false)).toBe(true);
    expect(matchesShortcut(germanZ, 'Mod+Y', false)).toBe(false);
  });
});
