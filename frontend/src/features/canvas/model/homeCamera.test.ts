import { describe, expect, it } from 'vitest';
import { blockOf, pageOf, sceneOf } from '../testing/fixtures';
import { visibleWorldRect, worldRectToScreen } from './camera';
import { rectContainsRect } from './geometry';
import { homeCamera, ORIGIN_CAMERA } from './homeCamera';
import { createEmptyScene } from './types';

const viewport = { width: 900, height: 700 };

describe('homeCamera', () => {
  it('starts an empty draft at the origin', () => {
    expect(homeCamera(createEmptyScene(), viewport)).toEqual(ORIGIN_CAMERA);
  });

  it('shows all content of a draft', () => {
    const scene = sceneOf(
      blockOf('a', { x: -2000, y: 0, width: 300, height: 200 }),
      blockOf('b', { x: 1500, y: 900, width: 300, height: 200 }),
    );
    const visible = visibleWorldRect(homeCamera(scene, viewport), viewport);
    for (const element of Object.values(scene.elements)) {
      expect(rectContainsRect(visible, element)).toBe(true);
    }
  });

  it('opens a PDF at the top of its first page, readable instead of showing all pages', () => {
    const pages = Array.from({ length: 30 }, (_, index) =>
      pageOf(`page-${index}`, { x: 0, y: index * 1100, width: 816, height: 1056 }),
    );
    const camera = homeCamera(sceneOf(...pages), viewport);
    const first = worldRectToScreen(camera, { x: 0, y: 0, width: 816, height: 1056 });
    expect(first.width).toBeGreaterThan(viewport.width * 0.85);
    expect(first.x).toBeGreaterThanOrEqual(0);
    expect(first.y).toBeGreaterThan(60);
    expect(first.y).toBeLessThan(120);
  });
});
