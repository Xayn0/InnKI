import { describe, expect, it } from 'vitest';
import {
  createEmptyScene,
  type PdfPageElement,
  type StrokeElement,
  type TextElement,
} from '@/features/canvas';
import { planPreview } from './previewPlan';

const strokeAt = (id: string, x: number, y: number): StrokeElement => ({
  id,
  type: 'stroke',
  author: 'user',
  createdAt: 0,
  x,
  y,
  width: 100,
  height: 40,
  tool: 'pen',
  color: 'ink.default',
  size: 2,
  points: [0, 0, 0.5, 100, 40, 0.5],
  simulatePressure: false,
});

const pdfPage = (id: string, pageNumber: number, y: number): PdfPageElement => ({
  id,
  type: 'pdf-page',
  author: 'user',
  createdAt: 0,
  x: 0,
  y,
  width: 600,
  height: 800,
  locked: true,
  assetId: 'pdf-1',
  pageNumber,
});

const textAt = (id: string, x: number, y: number): TextElement => ({
  id,
  type: 'text',
  author: 'user',
  createdAt: 0,
  x,
  y,
  width: 120,
  height: 30,
  text: 'note',
  fontSize: 16,
  color: 'ink.default',
});

describe('planPreview', () => {
  it('reports an empty scene with no pages', () => {
    expect(planPreview(createEmptyScene())).toEqual({
      pages: [],
      initialPage: 0,
      summary: 'Empty page',
    });
  });

  it('frames a normal draft in one padded region', () => {
    const s = strokeAt('s1', 100, 200);
    const plan = planPreview({ ...createEmptyScene(), elements: { s1: s }, order: ['s1'] });
    expect(plan.pages).toHaveLength(1);
    expect(plan.summary).toBe('1 stroke');
    expect(plan.pages[0]?.region.x).toBeLessThan(100);
    expect(plan.pages[0]?.region.width).toBeGreaterThan(100);
  });

  it('opens a multi-page PDF on the first annotated page', () => {
    const p1 = pdfPage('p1', 1, 0);
    const p2 = pdfPage('p2', 2, 840);
    const note = textAt('t1', 40, 900);
    const plan = planPreview({
      ...createEmptyScene(),
      elements: { p1, p2, t1: note },
      order: ['p1', 'p2', 't1'],
    });
    expect(plan.pages).toHaveLength(2);
    expect(plan.initialPage).toBe(1);
    expect(plan.summary).toBe('2 PDF pages · 1 text note');
  });

  it('slices very tall drafts into readable parts', () => {
    const top = strokeAt('s1', 0, 0);
    const bottom = strokeAt('s2', 0, 2000);
    const plan = planPreview({
      ...createEmptyScene(),
      elements: { s1: top, s2: bottom },
      order: ['s1', 's2'],
    });
    expect(plan.pages.length).toBeGreaterThan(1);
  });
});
