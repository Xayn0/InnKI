import { describe, expect, it } from 'vitest';
import { classifyPointer, type InputMode, type PointerDescription } from './classifyPointer';

const mode: InputMode = {
  tool: 'pen',
  fingerDrawing: false,
  panKeyHeld: false,
  penNearby: false,
};

function pointer(pointerType: string, overrides: Partial<PointerDescription> = {}) {
  return { pointerType, button: 0, buttons: 1, width: 24, height: 24, ...overrides };
}

describe('classifyPointer', () => {
  it('lets the pen use the active tool', () => {
    expect(classifyPointer(pointer('pen'), { ...mode, tool: 'lasso' })).toEqual({
      kind: 'tool',
      tool: 'lasso',
    });
  });

  it('erases with the eraser of the pen and selects with its side button', () => {
    const eraser = { kind: 'tool', tool: 'eraser' };
    const lasso = { kind: 'tool', tool: 'lasso' };
    expect(classifyPointer(pointer('pen', { button: 5, buttons: 32 }), mode)).toEqual(eraser);
    expect(classifyPointer(pointer('pen', { button: 2, buttons: 2 }), mode)).toEqual(lasso);
    expect(classifyPointer(pointer('pen', { button: 0, buttons: 3 }), mode)).toEqual(lasso);
  });

  it('pans with fingers unless finger drawing is on', () => {
    expect(classifyPointer(pointer('touch'), mode)).toEqual({ kind: 'navigate' });
    expect(classifyPointer(pointer('touch'), { ...mode, fingerDrawing: true })).toEqual({
      kind: 'tool',
      tool: 'pen',
    });
  });

  it('navigates with a finger when the hand tool is active', () => {
    const hand: InputMode = { ...mode, fingerDrawing: true, tool: 'hand' };
    expect(classifyPointer(pointer('touch'), hand)).toEqual({ kind: 'navigate' });
  });

  it('ignores touches while a pen is near and contacts as large as a palm', () => {
    const drawing = { ...mode, fingerDrawing: true };
    expect(classifyPointer(pointer('touch'), { ...drawing, penNearby: true }).kind).toBe('ignore');
    expect(classifyPointer(pointer('touch', { width: 95 }), drawing).kind).toBe('ignore');
  });

  it('uses the left mouse button for the tool, the middle one to pan and the right one to select', () => {
    expect(classifyPointer(pointer('mouse'), mode)).toEqual({ kind: 'tool', tool: 'pen' });
    expect(classifyPointer(pointer('mouse', { button: 1, buttons: 4 }), mode)).toEqual({
      kind: 'tool',
      tool: 'hand',
    });
    expect(classifyPointer(pointer('mouse', { button: 2, buttons: 2 }), mode)).toEqual({
      kind: 'tool',
      tool: 'lasso',
    });
  });

  it('pans with space held', () => {
    const hand = { kind: 'tool', tool: 'hand' };
    expect(classifyPointer(pointer('mouse'), { ...mode, panKeyHeld: true })).toEqual(hand);
    expect(classifyPointer(pointer('pen'), { ...mode, panKeyHeld: true })).toEqual(hand);
  });
});
