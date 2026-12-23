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

  it('erases with the eraser end, whatever tool is active', () => {
    expect(classifyPointer(pointer('pen', { button: 5, buttons: 32 }), mode)).toEqual({
      kind: 'tool',
      tool: 'eraser',
    });
  });

  it('keeps writing when the button on the side of the pen is pressed', () => {
    const pen = { kind: 'tool', tool: 'pen' };
    expect(classifyPointer(pointer('pen', { button: 0, buttons: 3 }), mode)).toEqual(pen);
    expect(classifyPointer(pointer('pen', { button: 2, buttons: 2 }), mode)).toEqual(pen);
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

  it('uses the left mouse button for the tool and the middle one to pan', () => {
    expect(classifyPointer(pointer('mouse'), mode)).toEqual({ kind: 'tool', tool: 'pen' });
    expect(classifyPointer(pointer('mouse', { button: 1, buttons: 4 }), mode)).toEqual({
      kind: 'tool',
      tool: 'hand',
    });
    expect(classifyPointer(pointer('mouse', { button: 2, buttons: 2 }), mode).kind).toBe('ignore');
  });

  it('pans with space held', () => {
    const hand = { kind: 'tool', tool: 'hand' };
    expect(classifyPointer(pointer('mouse'), { ...mode, panKeyHeld: true })).toEqual(hand);
    expect(classifyPointer(pointer('pen'), { ...mode, panKeyHeld: true })).toEqual(hand);
  });
});
