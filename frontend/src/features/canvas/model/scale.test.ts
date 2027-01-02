import { describe, expect, it } from 'vitest';
import type { AnnotationElement, ImageElement } from './types';
import { blockOf, pageOf, strokeInRect, textOf } from '../testing/fixtures';
import {
  canScaleElement,
  canScaleElements,
  clampScaleToPaper,
  computeCornerScale,
  MIN_RESIZE_DIMENSION,
  MIN_RESIZE_SCALE,
  MAX_RESIZE_SCALE,
  oppositeCorner,
  scaleElement,
  scaleElementsAboutAnchor,
  scaledRect,
} from './scale';

const imageOf = (id: string): ImageElement => ({
  id,
  type: 'image',
  author: 'user',
  createdAt: 0,
  assetId: 'img-1',
  x: 100,
  y: 100,
  width: 200,
  height: 120,
});

const annotationOf = (id: string): AnnotationElement => ({
  id,
  type: 'annotation',
  author: 'ai',
  createdAt: 0,
  style: 'cross',
  color: 'ink.red',
  x: 100,
  y: 100,
  width: 80,
  height: 40,
  scale: 1,
  note: 'Wrong',
  noteOffset: { x: 100, y: 10 },
});

describe('canScaleElements', () => {
  it('allows strokes, text, blocks, images, and annotations, and refuses pdf-page and locked elements', () => {
    const stroke = strokeInRect('s', { x: 10, y: 10, width: 100, height: 40 });
    const text = textOf('t', 'hello', { x: 10, y: 10 });
    const block = blockOf('b', { x: 10, y: 10, width: 100, height: 50 });
    const image = imageOf('i');
    const annotation = annotationOf('a');
    const page = pageOf('p', { x: 0, y: 0, width: 500, height: 700 });
    const locked = { ...stroke, id: 'locked', locked: true };

    expect(canScaleElements([])).toBe(false);
    expect(canScaleElements([stroke, text, block, image, annotation])).toBe(true);
    expect(canScaleElement(page)).toBe(false);
    expect(canScaleElement(locked)).toBe(false);
    expect(canScaleElements([stroke, page])).toBe(false);
    expect(canScaleElements([stroke, locked])).toBe(false);
  });
});

describe('geometry helpers', () => {
  const origin = { x: 100, y: 100, width: 200, height: 100 };

  it('computes opposite corners and scaled rects', () => {
    expect(oppositeCorner(origin, 'nw')).toEqual({ x: 300, y: 200 });
    expect(oppositeCorner(origin, 'ne')).toEqual({ x: 100, y: 200 });
    expect(oppositeCorner(origin, 'sw')).toEqual({ x: 300, y: 100 });
    expect(oppositeCorner(origin, 'se')).toEqual({ x: 100, y: 100 });

    expect(scaledRect(origin, { x: 100, y: 100 }, 2)).toEqual({
      x: 100,
      y: 100,
      width: 400,
      height: 200,
    });
    expect(scaledRect(origin, { x: 300, y: 200 }, 1.5)).toEqual({
      x: 0,
      y: 50,
      width: 300,
      height: 150,
    });
  });

  it('projects diagonal corner drags, respects min/max limits, and clamps to paperCorner', () => {
    expect(computeCornerScale(origin, 'se', { x: 300, y: 200 }, { x: 0, y: 0 })).toBeCloseTo(1);
    expect(computeCornerScale(origin, 'se', { x: 500, y: 300 }, { x: 0, y: 0 })).toBeCloseTo(2);
    expect(computeCornerScale(origin, 'nw', { x: 0, y: 50 }, { x: 0, y: 0 })).toBeCloseTo(1.5);
    expect(computeCornerScale(origin, 'nw', { x: -200, y: -100 }, { x: 0, y: 0 })).toBeCloseTo(1.5);
    expect(computeCornerScale(origin, 'se', { x: 100, y: 100 }, null)).toBe(MIN_RESIZE_SCALE);
    expect(computeCornerScale(origin, 'se', { x: 5000, y: 5000 }, null)).toBe(MAX_RESIZE_SCALE);

    const tiny = { x: 100, y: 100, width: 20, height: 10 };
    expect(clampScaleToPaper(tiny, { x: 100, y: 100 }, 0.1, null)).toBe(MIN_RESIZE_DIMENSION / 20);

    const ultraTiny = { x: 100, y: 100, width: 10, height: 8 };
    expect(clampScaleToPaper(ultraTiny, { x: 100, y: 100 }, 0.5, null)).toBe(1);
  });
});

describe('scaleElement', () => {
  it('scales strokes, text, blocks, images, and annotations and keeps pdf-page untouched', () => {
    const stroke = {
      ...strokeInRect('s', { x: 100, y: 100, width: 100, height: 50 }),
      size: 4,
      points: [0, 0, 0.3, 100, 50, 0.8],
    };
    const scaledStroke = scaleElement(stroke, { x: 100, y: 100 }, { x: 50, y: 50 }, 2);
    expect(scaledStroke.type).toBe('stroke');
    if (scaledStroke.type === 'stroke') {
      expect(scaledStroke).toMatchObject({ x: 50, y: 50, width: 200, height: 100 });
      expect(scaledStroke.size).toBeCloseTo(4 * Math.pow(2, 0.55));
      expect(scaledStroke.points).toEqual([0, 0, 0.3, 200, 100, 0.8]);
    }

    const text = textOf('t', 'Hi', { x: 100, y: 100 });
    const scaledText = scaleElement(text, { x: 100, y: 100 }, { x: 100, y: 100 }, 1.5);
    expect(scaledText).toMatchObject({ x: 100, y: 100, fontSize: 30, width: 30, height: 45 });

    const block = { ...blockOf('b', { x: 100, y: 100, width: 200, height: 100 }), scale: 1 };
    const scaledBlock = scaleElement(block, { x: 100, y: 100 }, { x: 100, y: 100 }, 1.5);
    expect(scaledBlock).toMatchObject({ width: 300, height: 150, scale: 1.5 });

    const image = imageOf('i');
    const scaledImage = scaleElement(image, { x: 100, y: 100 }, { x: 100, y: 100 }, 0.5);
    expect(scaledImage).toMatchObject({ x: 100, y: 100, width: 100, height: 60 });

    const annotation = annotationOf('a');
    const scaledAnnotation = scaleElement(annotation, { x: 100, y: 100 }, { x: 100, y: 100 }, 2);
    expect(scaledAnnotation).toMatchObject({
      x: 100,
      y: 100,
      width: 160,
      height: 80,
      scale: 2,
      noteOffset: { x: 200, y: 20 },
    });

    const page = pageOf('p', { x: 0, y: 0, width: 500, height: 700 });
    expect(scaleElement(page, { x: 0, y: 0 }, { x: 20, y: 20 }, 2)).toEqual(page);

    const origin = { x: 100, y: 100, width: 200, height: 120 };
    const mixed = scaleElementsAboutAnchor([stroke, image], origin, { x: 100, y: 100 }, 1.5);
    expect(mixed[0]).toMatchObject({ x: 100, y: 100, width: 150, height: 75 });
    expect(mixed[1]).toMatchObject({ x: 100, y: 100, width: 300, height: 180 });
  });

  it('uses the clamped effective scale for position on text and block resize', () => {
    const bigText = {
      ...textOf('t-big', 'Title', { x: 200, y: 200 }),
      width: 100,
      height: 300,
      fontSize: 200,
    };
    const [scaledText] = scaleElementsAboutAnchor(
      [bigText],
      { x: 200, y: 200, width: 100, height: 300 },
      { x: 300, y: 500 },
      2,
    );
    expect(scaledText).toMatchObject({ x: 180, y: 140, fontSize: 240, width: 120, height: 360 });

    const bigBlock = {
      ...blockOf('b-big', { x: 200, y: 200, width: 100, height: 300 }),
      scale: 5,
    };
    const [scaledBlock] = scaleElementsAboutAnchor(
      [bigBlock],
      { x: 200, y: 200, width: 100, height: 300 },
      { x: 300, y: 500 },
      2,
    );
    expect(scaledBlock).toMatchObject({ x: 180, y: 140, scale: 6, width: 120, height: 360 });
  });
});
