import { describe, expect, it } from 'vitest';
import { matchShortcut } from './shortcuts';

function press(combo: string) {
  const keys = combo.split(' ');
  return matchShortcut({
    key: keys.at(-1) ?? '',
    ctrlKey: keys.includes('Ctrl'),
    metaKey: keys.includes('Meta'),
    shiftKey: keys.includes('Shift'),
    altKey: keys.includes('Alt'),
  });
}

describe('matchShortcut', () => {
  it('undoes and redoes on Windows and Mac', () => {
    expect(press('Ctrl z')).toEqual({ kind: 'undo' });
    expect(press('Meta z')).toEqual({ kind: 'undo' });
    expect(press('Ctrl Shift Z')).toEqual({ kind: 'redo' });
    expect(press('Ctrl y')).toEqual({ kind: 'redo' });
  });

  it('picks tools with single letters, also with caps lock on', () => {
    expect(press('p')).toEqual({ kind: 'tool', tool: 'pen' });
    expect(press('E')).toEqual({ kind: 'tool', tool: 'eraser' });
  });

  it('leaves app and browser shortcuts alone', () => {
    for (const combo of ['Ctrl p', 'Ctrl k', 'Ctrl t', 'Alt d', 'Ctrl Alt z', 'x', 'F5']) {
      expect(press(combo)).toBeNull();
    }
  });

  it('knows the zoom and selection keys', () => {
    expect(press('Ctrl +')?.kind).toBe('zoomIn');
    expect(press('-')?.kind).toBe('zoomOut');
    expect(press('Ctrl 0')?.kind).toBe('zoomReset');
    expect(press('Ctrl a')?.kind).toBe('selectAll');
    expect(press('Backspace')?.kind).toBe('delete');
  });
});
