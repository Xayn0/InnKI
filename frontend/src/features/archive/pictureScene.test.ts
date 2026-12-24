import { expect, it } from 'vitest';
import type { CanvasElement } from '@/features/canvas';
import { AI_COLOR, sceneForPicture, type PictureMode } from './pictureScene';
import { contentOf, element, image, stroke, text } from './testFixtures';

const RESULT = { kind: 'markdown', title: 'Result', markdown: '42' } as const;

function prepare(mode: PictureMode, ...elements: CanvasElement[]) {
  return sceneForPicture(contentOf(...elements).scene, mode).elements;
}

it('turns blocks into text inside of their frames', () => {
  const { block } = prepare('normal', element('block', 'block', { data: RESULT, scale: 2 }));
  expect(block).toMatchObject({
    type: 'text',
    text: 'Result\n42',
    fontSize: 26,
    x: 8,
    y: 6,
    width: 84,
    height: 38,
  });
});

it('colors everything by its author to highlight the AI', () => {
  const colorOf = (item?: CanvasElement) => (item && 'color' in item ? item.color : null);
  const elements = prepare(
    'ai',
    stroke('user'),
    stroke('ai', { author: 'ai' }),
    element('block', 'block', { data: RESULT, author: 'ai' }),
    stroke('marker', { author: 'ai', tool: 'highlighter' }),
    image('image', 'file'),
  );
  expect(colorOf(elements.ai)).toBe(AI_COLOR);
  expect(colorOf(elements.block)).toBe(AI_COLOR);
  expect(colorOf(elements.user)).not.toBe(AI_COLOR);
  // Still transparent.
  expect(colorOf(elements.marker)).toContain('/ 0.28');
  expect(elements.image).toEqual(image('image', 'file'));
});

it('leaves the colors alone otherwise', () => {
  const typed = text('typed', 'Text', { color: 'ink.red' });
  expect(prepare('normal', typed)).toEqual({ typed });
});
