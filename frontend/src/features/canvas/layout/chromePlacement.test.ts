import { describe, expect, it } from 'vitest';
import { rectContainsRect } from '../model/geometry';
import type { Rect } from '../model/types';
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
  const actions = { width: 80, height: 36 };
  const target = { x: 100, y: 200, width: 300, height: 100 };
  const place = (request: { target: Rect; note?: Rect; obstacles?: Rect[] }) =>
    placePreviewActions({ actions, viewport, obstacles: [], ...request });

  it('sits above the top-right corner of the proposal', () => {
    expect(place({ target })).toEqual({ x: 320, y: 159 });
  });

  it('moves beside, below or behind the note when the spots before are taken', () => {
    const lineAbove = { x: 100, y: 150, width: 300, height: 30 };
    const lineBelow = { x: 100, y: 310, width: 300, height: 30 };
    const note = { x: 410, y: 240, width: 150, height: 20 };
    expect(place({ target, obstacles: [lineAbove] })).toEqual({ x: 405, y: 232 });
    expect(place({ target, note, obstacles: [lineAbove, note] })).toEqual({ x: 320, y: 305 });
    expect(place({ target, note, obstacles: [lineAbove, note, lineBelow] })).toEqual({
      x: 565,
      y: 232,
    });
  });

  it('does not cover the title of a proposal right below the toolbar', () => {
    expect(place({ target: { ...target, y: 70 } })).toEqual({ x: 405, y: 102 });
    // Here every spot covers something, and the title is worth more than the rest.
    const wide = { x: 0, y: 70, width: 800, height: 530 };
    expect(place({ target: wide })?.y).toBeGreaterThan(110);
  });

  it('stays on screen while part of the proposal is visible, then disappears', () => {
    const cutOff = { x: 600, y: -300, width: 900, height: 1200 };
    const spot = place({ target: cutOff });
    const free = { x: 0, y: 64, width: 800, height: 536 };
    expect(spot && rectContainsRect(free, { ...spot, ...actions })).toBe(true);
    expect(place({ target: { ...cutOff, x: 900 } })).toBeNull();
  });
});
