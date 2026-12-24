import { describe, expect, it } from 'vitest';
import { blockOf, pageOf, sceneOf } from '../testing/fixtures';
import { visibleWorldRect, worldRectToScreen, worldToScreen } from './camera';
import { rectContainsRect } from './geometry';
import { homeCamera, ORIGIN_CAMERA, resizeCamera, returnCamera } from './homeCamera';
import { cornerCamera, EDGE_PX, findPaperCorner } from './paper';
import { createEmptyScene } from './types';

const viewport = { width: 900, height: 700 };
const ORIGIN = { x: 0, y: 0 };

describe('homeCamera', () => {
  it('starts an empty draft at the corner of its paper', () => {
    expect(homeCamera(createEmptyScene(), viewport, ORIGIN)).toEqual(cornerCamera(ORIGIN));
  });

  it('shows a small draft from the corner instead of in the middle, also when zoomed out', () => {
    const line = blockOf('a', { x: 500, y: 300, width: 250, height: 120 });
    expect(homeCamera(sceneOf(line), viewport, ORIGIN)).toEqual(cornerCamera(ORIGIN));
    const wide = blockOf('b', { x: 40, y: 40, width: 1500, height: 300 });
    const camera = homeCamera(sceneOf(wide), viewport, ORIGIN);
    expect(camera.zoom).toBeLessThan(1);
    expect(worldToScreen(camera, ORIGIN).x).toBeCloseTo(EDGE_PX.x);
  });

  it('shows all content of a draft', () => {
    const scene = sceneOf(
      blockOf('a', { x: -2000, y: 0, width: 300, height: 200 }),
      blockOf('b', { x: 1500, y: 900, width: 300, height: 200 }),
    );
    const visible = visibleWorldRect(homeCamera(scene, viewport, findPaperCorner(scene)), viewport);
    for (const element of Object.values(scene.elements)) {
      expect(rectContainsRect(visible, element)).toBe(true);
    }
  });

  it('opens a long column at its top, readable instead of showing all of it', () => {
    const phone = { width: 390, height: 700 };
    const sections = Array.from({ length: 6 }, (_, index) =>
      blockOf(`section-${index}`, { x: 0, y: index * 300, width: 320, height: 250 }),
    );
    const camera = homeCamera(sceneOf(...sections), phone, ORIGIN);
    const first = worldRectToScreen(camera, { x: 0, y: 0, width: 320, height: 250 });
    expect(first.width).toBeGreaterThan(300);
    expect(first.x).toBeGreaterThan(0);
    expect(first.y).toBeCloseTo(76);
  });

  it('opens a PDF at the top of its first page, readable instead of showing all pages', () => {
    const pages = Array.from({ length: 30 }, (_, index) =>
      pageOf(`page-${index}`, { x: 0, y: index * 1100, width: 816, height: 1056 }),
    );
    const camera = homeCamera(sceneOf(...pages), viewport, null);
    const first = worldRectToScreen(camera, { x: 0, y: 0, width: 816, height: 1056 });
    expect(first.width).toBeGreaterThan(viewport.width * 0.85);
    expect(first.x).toBeGreaterThanOrEqual(0);
    expect(first.y).toBeGreaterThan(60);
    expect(first.y).toBeLessThan(120);
  });
});

describe('resizeCamera', () => {
  const page = { x: 0, y: 0, width: 816, height: 1056 };
  const scene = sceneOf(pageOf('page', page));
  const narrow = { width: 460, height: 700 };

  it('keeps a PDF at page width, on the same line', () => {
    const home = homeCamera(scene, viewport, null);
    const reading = { ...home, y: home.y + 500 };
    const camera = resizeCamera(reading, scene, viewport, narrow);
    expect(rectContainsRect(visibleWorldRect(camera, narrow), { ...page, y: 600, height: 1 })).toBe(
      true,
    );
    expect(camera.y + 76 / camera.zoom).toBeCloseTo(reading.y + 76 / reading.zoom);
    expect(resizeCamera(camera, scene, narrow, viewport).zoom).toBeCloseTo(home.zoom);
  });

  it('leaves drafts and a zoom chosen by the user alone', () => {
    const camera = { x: 10, y: 20, zoom: 2 };
    expect(resizeCamera(camera, scene, viewport, narrow)).toBe(camera);
    expect(resizeCamera(ORIGIN_CAMERA, createEmptyScene(), viewport, narrow)).toBe(ORIGIN_CAMERA);
  });
});

describe('returnCamera', () => {
  it('shows all of a draft again', () => {
    const scene = sceneOf(blockOf('a', { x: 0, y: 0, width: 300, height: 200 }));
    const lost = { x: 5000, y: 5000, zoom: 2 };
    expect(returnCamera(lost, scene, viewport, ORIGIN)).toEqual(
      homeCamera(scene, viewport, ORIGIN),
    );
  });

  it('goes to the page of a PDF that is closest, not to the first one', () => {
    const pages = Array.from({ length: 30 }, (_, index) =>
      pageOf(`page-${index}`, { x: 0, y: index * 1100, width: 816, height: 1056 }),
    );
    const besidePage20 = { x: 3000, y: 20 * 1100 + 100, zoom: 1 };
    const camera = returnCamera(besidePage20, sceneOf(...pages), viewport, null);
    expect(
      worldRectToScreen(camera, { x: 0, y: 20 * 1100, width: 816, height: 1056 }).y,
    ).toBeCloseTo(76);
  });
});
