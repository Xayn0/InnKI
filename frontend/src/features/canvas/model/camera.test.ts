import { describe, expect, it } from 'vitest';
import {
  fitRect,
  MAX_ZOOM,
  MIN_ZOOM,
  panCamera,
  revealCamera,
  screenToWorld,
  visibleWorldRect,
  worldRectToScreen,
  worldToScreen,
  zoomCameraAt,
} from './camera';
import { rectCenter, rectContainsRect } from './geometry';

const viewport = { width: 1000, height: 800 };
const noInsets = { top: 0, right: 0, bottom: 0, left: 0 };

describe('world and screen conversion', () => {
  it('maps the camera position to the top-left corner of the screen', () => {
    expect(worldToScreen({ x: 50, y: 20, zoom: 2 }, { x: 50, y: 20 })).toEqual({ x: 0, y: 0 });
    expect(worldToScreen({ x: 50, y: 20, zoom: 2 }, { x: 60, y: 40 })).toEqual({ x: 20, y: 40 });
  });

  it('round-trips', () => {
    const camera = { x: -13.5, y: 220, zoom: 0.75 };
    const screen = worldToScreen(camera, screenToWorld(camera, { x: 317, y: 42 }));
    expect(screen.x).toBeCloseTo(317);
    expect(screen.y).toBeCloseTo(42);
  });

  it('shows more of the world when zoomed out', () => {
    expect(visibleWorldRect({ x: 10, y: 10, zoom: 0.5 }, viewport)).toEqual({
      x: 10,
      y: 10,
      width: 2000,
      height: 1600,
    });
  });
});

describe('panCamera', () => {
  it('moves content with the finger, whatever the zoom', () => {
    const after = panCamera({ x: 0, y: 0, zoom: 4 }, { x: 30, y: -10 });
    expect(worldToScreen(after, { x: 25, y: 25 })).toEqual({ x: 130, y: 90 });
  });
});

describe('zoomCameraAt', () => {
  it('keeps the point under the cursor fixed', () => {
    const before = { x: 100, y: -40, zoom: 1 };
    const cursor = { x: 420, y: 77 };
    const after = zoomCameraAt(before, cursor, 3);
    const cursorAfter = worldToScreen(after, screenToWorld(before, cursor));
    expect(after.zoom).toBe(3);
    expect(cursorAfter.x).toBeCloseTo(cursor.x);
    expect(cursorAfter.y).toBeCloseTo(cursor.y);
  });

  it('clamps to the zoom range without drifting', () => {
    const camera = { x: 5, y: 5, zoom: MAX_ZOOM };
    const zoomedIn = zoomCameraAt(camera, { x: 300, y: 300 }, 50);
    expect(zoomedIn.zoom).toBe(MAX_ZOOM);
    expect(zoomedIn.x).toBeCloseTo(5);
    expect(zoomedIn.y).toBeCloseTo(5);
    expect(zoomCameraAt(camera, { x: 0, y: 0 }, 0.0001).zoom).toBe(MIN_ZOOM);
  });
});

describe('fitRect', () => {
  it('centers content and zooms out until it fits', () => {
    const rect = { x: -500, y: 100, width: 4000, height: 800 };
    const camera = fitRect(rect, viewport, { insets: noInsets });
    expect(camera.zoom).toBe(0.25);
    expect(rectCenter(worldRectToScreen(camera, rect))).toEqual({ x: 500, y: 400 });
  });

  it('does not blow up small content', () => {
    expect(fitRect({ x: 0, y: 0, width: 10, height: 10 }, viewport).zoom).toBe(1);
  });
});

describe('revealCamera', () => {
  const insets = { top: 60, right: 20, bottom: 20, left: 20 };
  const atOrigin = { x: 0, y: 0, zoom: 1 };

  it('leaves the camera alone when the rect is already visible', () => {
    const visible = { x: 100, y: 100, width: 50, height: 50 };
    expect(revealCamera(atOrigin, visible, viewport, insets)).toBe(atOrigin);
  });

  it('pans just far enough, keeping the zoom', () => {
    const offscreen = { x: 1200, y: 100, width: 100, height: 50 };
    expect(revealCamera(atOrigin, offscreen, viewport, insets)).toEqual({ x: 320, y: 0, zoom: 1 });
  });

  it('zooms out when the rect is larger than the free area', () => {
    const wide = { x: 0, y: 0, width: 3000, height: 200 };
    const camera = revealCamera(atOrigin, wide, viewport, insets);
    const free = { x: 19.99, y: 59.99, width: 960.02, height: 720.02 };
    expect(camera.zoom).toBeLessThan(1);
    expect(rectContainsRect(free, worldRectToScreen(camera, wide))).toBe(true);
  });

  it('does not center the rect when zooming out, so that the page moves little', () => {
    const wide = { x: 20, y: 60, width: 1200, height: 100 };
    const { x, y } = worldRectToScreen(revealCamera(atOrigin, wide, viewport, insets), wide);
    expect([x, y].map(Math.round)).toEqual([20, 60]);
  });
});
