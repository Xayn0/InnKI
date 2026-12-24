import { describe, expect, it } from 'vitest';
import { blockOf, pageOf, sceneOf } from '../testing/fixtures';
import { panCamera, visibleWorldRect, worldToScreen, zoomCameraAt } from './camera';
import { rectBottom, rectRight } from './geometry';
import {
  clipToPaper,
  cornerCamera,
  EDGE_PX,
  findPaperCorner,
  keepOnPaper,
  stopAtEdge,
  type Paper,
} from './paper';
import { createEmptyScene, type AnnotationElement } from './types';

const ORIGIN = { x: 0, y: 0 };

const circle: AnnotationElement = {
  id: 'mark',
  type: 'annotation',
  style: 'circle',
  color: 'ink.ai',
  author: 'ai',
  createdAt: 0,
  x: 2,
  y: 2,
  width: 40,
  height: 20,
};

describe('findPaperCorner', () => {
  it('is (0, 0) for a new draft, however close to the edge its content is', () => {
    expect(findPaperCorner(createEmptyScene())).toEqual(ORIGIN);
    const atEdge = blockOf('a', { x: 0, y: 3, width: 50, height: 50 });
    // The circle itself reaches over the edge.
    expect(findPaperCorner(sceneOf(atEdge, circle))).toEqual(ORIGIN);
  });

  it('lies before the content of a draft from version 1.0, on each side that needs it', () => {
    const left = blockOf('a', { x: -200, y: 40, width: 100, height: 80 });
    expect(findPaperCorner(sceneOf(left))).toEqual({ x: -232, y: 0 });
    const above = blockOf('b', { x: 10, y: -50, width: 100, height: 80 });
    expect(findPaperCorner(sceneOf(left, above))).toEqual({ x: -232, y: -82 });
  });

  it('leaves room for the note of an AI mark', () => {
    const withNote = { ...circle, note: 'Sign', noteOffset: { x: -102, y: 0 } };
    expect(findPaperCorner(sceneOf(withNote))).toEqual({ x: -132, y: 0 });
  });

  it('does not exist for a PDF', () => {
    const page = pageOf('p', { x: 0, y: 0, width: 816, height: 1056 });
    expect(findPaperCorner(sceneOf(page))).toBeNull();
  });
});

describe('stopAtEdge', () => {
  const elements = [
    blockOf('a', { x: 50, y: 80, width: 20, height: 20 }),
    blockOf('b', { x: 200, y: 30, width: 20, height: 20 }),
  ];

  it('moves elements only as far as the first one can go', () => {
    expect(stopAtEdge(elements, { x: -120, y: -10 }, ORIGIN)).toEqual({ x: -50, y: -10 });
    expect(stopAtEdge(elements, { x: 500, y: -200 }, ORIGIN)).toEqual({ x: 500, y: -30 });
  });

  it('does not limit anything in a PDF', () => {
    const offset = { x: -120, y: -200 };
    expect(stopAtEdge(elements, offset, null)).toBe(offset);
  });
});

describe('clipToPaper', () => {
  it('cuts off what lies beyond the edges', () => {
    const area = { x: -100, y: 20, width: 300, height: 50 };
    expect(clipToPaper(area, ORIGIN)).toEqual({ x: 0, y: 20, width: 200, height: 50 });
    expect(clipToPaper(area, null)).toEqual(area);
  });
});

describe('keepOnPaper', () => {
  const viewport = { width: 1000, height: 800 };
  const content = { x: 100, y: 100, width: 1900, height: 1400 };
  const written: Paper = { corner: ORIGIN, content };
  const empty: Paper = { corner: ORIGIN, content: null };
  const far = { x: 90_000, y: 90_000, zoom: 1 };

  it.each([0.1, 0.5, 1, 2, 8])('stops at the corner, with the same strip at zoom %s', (zoom) => {
    const camera = keepOnPaper({ x: -900, y: -900, zoom }, written, viewport);
    const corner = worldToScreen(camera, ORIGIN);
    expect(corner.x).toBeCloseTo(EDGE_PX.x);
    expect(corner.y).toBeCloseTo(EDGE_PX.y);
  });

  it('makes an empty draft a single screen', () => {
    expect(keepOnPaper(far, empty, viewport)).toEqual(cornerCamera(ORIGIN));
  });

  it('leaves about a screen of free paper after the content, with the last of it in view', () => {
    const visible = visibleWorldRect(keepOnPaper(far, written, viewport), viewport);
    expect(rectRight(visible) - rectRight(content)).toBeGreaterThan(viewport.width * 0.9);
    expect(rectBottom(visible) - rectBottom(content)).toBeGreaterThan(viewport.height * 0.8);
    expect(visible.x).toBeLessThan(rectRight(content));
    expect(visible.y + EDGE_PX.y).toBeLessThan(rectBottom(content));
  });

  it('allows as much free paper when zoomed in', () => {
    const visible = visibleWorldRect(keepOnPaper({ ...far, zoom: 4 }, empty, viewport), viewport);
    expect(rectRight(visible)).toBeGreaterThan(viewport.width * 0.9);
  });

  it('does not limit a PDF', () => {
    expect(keepOnPaper(far, { corner: null, content }, viewport)).toBe(far);
  });

  it('lets the user zoom in anywhere on the screen without moving that point', () => {
    const from = cornerCamera(ORIGIN, 0.5);
    const zoomed = zoomCameraAt(from, { x: 900, y: 700 }, 3);
    expect(keepOnPaper(zoomed, empty, viewport, from)).toEqual(zoomed);
  });

  it('leaves a view alone that is out of bounds after an undo, but not farther out', () => {
    const from = { x: 5000, y: 6000, zoom: 1 };
    const onwards = panCamera(from, { x: -80, y: -80 });
    expect(keepOnPaper(onwards, written, viewport, from)).toEqual(from);
    const back = panCamera(from, { x: 80, y: 80 });
    expect(keepOnPaper(back, written, viewport, from)).toEqual(back);
  });

  it('does the same beyond the corner', () => {
    const from = { x: -272, y: -76, zoom: 1 };
    const onwards = panCamera(from, { x: 50, y: 0 });
    expect(keepOnPaper(onwards, written, viewport, from)).toEqual(from);
    const zoomedOut = zoomCameraAt(from, { x: 900, y: 0 }, 0.5);
    const kept = keepOnPaper(zoomedOut, written, viewport, from);
    expect(worldToScreen(kept, ORIGIN).x).toBeCloseTo(272);
  });
});
