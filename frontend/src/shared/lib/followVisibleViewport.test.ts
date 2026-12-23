import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { followVisibleViewport } from './followVisibleViewport';

const { documentElement } = document;
let viewport: EventTarget & { offsetTop: number; height: number; scale: number };

const change = (patch: Partial<typeof viewport>) => {
  Object.assign(viewport, patch);
  viewport.dispatchEvent(new Event('resize'));
};
const variables = () =>
  ['--visible-top', '--visible-height'].map((name) => documentElement.style.getPropertyValue(name));

beforeEach(() => {
  viewport = Object.assign(new EventTarget(), { offsetTop: 0, height: 800, scale: 1 });
  vi.stubGlobal('visualViewport', viewport);
  vi.spyOn(documentElement, 'clientHeight', 'get').mockReturnValue(800);
  followVisibleViewport();
});

afterEach(() => {
  change({ offsetTop: 0, height: 800, scale: 1 });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('follows the part of the page above the keyboard, until it closes', () => {
  change({ offsetTop: 210, height: 460 });
  expect(variables()).toEqual(['210px', '460px']);
  change({ offsetTop: 0, height: 800 });
  expect(variables()).toEqual(['', '']);
});

it('leaves the layout alone for browser bars and when zooming in', () => {
  change({ height: 740 });
  expect(variables()).toEqual(['', '']);
  change({ height: 400, scale: 2 });
  expect(variables()).toEqual(['', '']);
});
