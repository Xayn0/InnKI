import { describe, expect, it } from 'vitest';
import { placePreviewActions, placeSelectionToolbar } from './chromePlacement';

const viewport = { width: 800, height: 600 };
const toolbar = { width: 200, height: 40 };

describe('placeSelectionToolbar', () => {
  it('sits centered above the selection', () => {
    const selection = { x: 300, y: 300, width: 100, height: 50 };
    expect(placeSelectionToolbar(selection, toolbar, viewport)).toEqual({ x: 250, y: 250 });
  });

  it('disappears with a selection that is scrolled off screen', () => {
    const offscreen = { x: -300, y: 300, width: 100, height: 50 };
    expect(placeSelectionToolbar(offscreen, toolbar, viewport)).toBeNull();
  });

  it('moves below when the canvas toolbar is in the way', () => {
    const selection = { x: 300, y: 80, width: 100, height: 50 };
    expect(placeSelectionToolbar(selection, toolbar, viewport)?.y).toBe(140);
  });

  it('stays on screen for selections at the edge or larger than the screen', () => {
    const corner = { x: 780, y: 300, width: 100, height: 50 };
    expect(placeSelectionToolbar(corner, toolbar, viewport)?.x).toBe(592);
    const huge = { x: -500, y: -500, width: 2000, height: 2000 };
    expect(placeSelectionToolbar(huge, toolbar, viewport)?.y).toBe(64);
  });
});

describe('placePreviewActions', () => {
  const pill = { width: 80, height: 36 };

  it('sits above the top-right corner of the proposal', () => {
    const target = { x: 100, y: 200, width: 300, height: 100 };
    expect(placePreviewActions(target, pill, viewport)).toEqual({ x: 320, y: 159 });
  });

  it('stays reachable while part of the proposal is visible, then disappears', () => {
    const cutOff = { x: 600, y: -300, width: 900, height: 700 };
    expect(placePreviewActions(cutOff, pill, viewport)).toEqual({ x: 712, y: 64 });
    expect(placePreviewActions({ ...cutOff, x: 900 }, pill, viewport)).toBeNull();
  });
});
