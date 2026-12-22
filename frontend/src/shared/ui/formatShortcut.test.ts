import { describe, expect, it } from 'vitest';
import { formatShortcut } from './formatShortcut';

describe('formatShortcut', () => {
  it('uses symbols without separators on Apple devices', () => {
    expect(formatShortcut('Mod+Shift+Z', true)).toBe('⌘⇧Z');
  });

  it('spells out modifiers elsewhere', () => {
    expect(formatShortcut('Mod+Shift+Z', false)).toBe('Ctrl+Shift+Z');
  });
});
