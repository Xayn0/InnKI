import { expect, it } from 'vitest';
import { createEmptyScene, type CanvasElement, type SceneData } from '../model/types';
import { renderSvg } from './renderSvg';

const BASE = { author: 'user' as const, createdAt: 0, x: 10, y: 20, width: 100, height: 40 };

function sceneOf(...elements: CanvasElement[]): SceneData {
  return {
    ...createEmptyScene(),
    elements: Object.fromEntries(elements.map((element) => [element.id, element])),
    order: elements.map(({ id }) => id),
  };
}

const parse = (svg: string | null) =>
  new DOMParser().parseFromString(`<body>${svg}</body>`, 'text/html');

it('has nothing to show for an empty scene', () => {
  expect(renderSvg(createEmptyScene(), () => null)).toBeNull();
});

it('draws ink as shapes above typed content', () => {
  const scene = sceneOf(
    {
      ...BASE,
      id: 'ink',
      type: 'stroke',
      tool: 'pen',
      color: 'ink.blue',
      size: 4,
      points: [0, 0, 0.5, 50, 20, 0.5, 100, 40, 0.5],
      simulatePressure: false,
    },
    { ...BASE, id: 'text', type: 'text', text: 'Hello', fontSize: 20, color: 'ink.default' },
  );
  const [below, above] = parse(renderSvg(scene, () => null)).querySelectorAll('g');
  expect(below?.textContent).toBe('Hello');
  expect(above?.querySelector('path')?.getAttribute('fill')).toBe('#1f5fbf');
});

it('lets nothing in a document become markup or styles', () => {
  const evil = '"><img src=x onerror=alert(1)>';
  const scene = sceneOf(
    {
      ...BASE,
      id: 'text',
      type: 'text',
      text: evil,
      fontSize: 20,
      color: 'red;background:url(//evil)',
    },
    { ...BASE, id: 'block', type: 'block', data: { kind: 'markdown', markdown: evil } },
    { ...BASE, id: 'image', type: 'image', assetId: 'a' },
  );
  const page = parse(renderSvg(scene, () => evil));
  expect(page.querySelector('img')).toBeNull();
  expect(page.querySelector('.typed')?.getAttribute('style')).not.toContain('url');
  expect(page.querySelector('image')?.getAttribute('href')).toBe(evil);
});

it('shows notes and blocks at their scale', () => {
  const mark = {
    ...BASE,
    type: 'annotation',
    style: 'circle',
    color: 'ink.ai',
    note: 'Why?',
  } as const;
  const block = { ...BASE, type: 'block', data: { kind: 'markdown', markdown: 'So' } } as const;
  const fontSizes = (scale?: number) => {
    const scene = sceneOf({ ...mark, id: 'mark', scale }, { ...block, id: 'block', scale });
    const typed = parse(renderSvg(scene, () => null)).querySelectorAll<HTMLElement>('.typed');
    return [...typed].map((element) => element.style.fontSize);
  };
  expect(fontSizes()).toEqual(['14px', '15px']);
  expect(fontSizes(6)).toEqual(['84px', '90px']);
});
