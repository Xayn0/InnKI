import { describe, expect, it } from 'vitest';
import { createEmptyScene, type SceneData, type StrokeElement } from '@/features/canvas';
import { legibleSide, planDocumentPictures } from './planPictures';
import { sceneForPicture } from './renderPictures';

function stroke(id: string, x: number, y: number, author: 'user' | 'ai' = 'user'): StrokeElement {
  return {
    id,
    type: 'stroke',
    author,
    createdAt: 0,
    x,
    y,
    width: 30,
    height: 16,
    tool: 'pen',
    color: 'ink.default',
    size: 3,
    points: [0, 0, 0.5, 30, 16, 0.5],
    simulatePressure: false,
  };
}

describe('planDocumentPictures', () => {
  it('returns nothing for an empty draft', () => {
    expect(planDocumentPictures('draft', createEmptyScene(), () => true)).toEqual([]);
  });

  it('uses a single picture for a normal draft and marks whether AI contributed', () => {
    const scene: SceneData = {
      ...createEmptyScene(),
      elements: {
        u1: stroke('u1', 0, 0, 'user'),
        a1: stroke('a1', 100, 40, 'ai'),
      },
      order: ['u1', 'a1'],
    };
    const parts = planDocumentPictures('draft', scene, () => true);
    expect(parts).toHaveLength(1);
    expect(parts[0]?.hasAi).toBe(true);
  });

  it('splits a tall canvas into multiple reading-order parts legible at writing size', () => {
    const elements: SceneData['elements'] = {};
    const order: string[] = [];
    // Place strokes from y=0 down to y=6000 with small 16-unit handwriting.
    for (let i = 0; i < 6; i += 1) {
      const id = `s${i}`;
      order.push(id);
      elements[id] = stroke(id, 40, i * 1200, i === 5 ? 'ai' : 'user');
    }
    const scene: SceneData = { ...createEmptyScene(), elements, order };
    expect(legibleSide(scene)).toBeLessThan(2000);
    const parts = planDocumentPictures('draft', scene, () => true);
    expect(parts.length).toBeGreaterThan(1);
    // Reading order: y increases from part to part.
    for (let i = 1; i < parts.length; i += 1) {
      expect(parts[i]!.bounds.y).toBeGreaterThanOrEqual(parts[i - 1]!.bounds.y);
    }
    expect(parts[0]?.hasAi).toBe(false);
    expect(parts.at(-1)?.hasAi).toBe(true);
  });

  it('renders only annotated pages for PDF documents', () => {
    const scene: SceneData = {
      ...createEmptyScene('blank'),
      elements: {
        p1: {
          id: 'p1',
          type: 'pdf-page',
          author: 'user',
          createdAt: 0,
          x: 0,
          y: 0,
          width: 600,
          height: 800,
          assetId: 'pdf',
          pageNumber: 1,
          locked: true,
        },
        p2: {
          id: 'p2',
          type: 'pdf-page',
          author: 'user',
          createdAt: 0,
          x: 0,
          y: 850,
          width: 600,
          height: 800,
          assetId: 'pdf',
          pageNumber: 2,
          locked: true,
        },
        note: stroke('note', 50, 900, 'ai'),
      },
      order: ['p1', 'p2', 'note'],
    };
    const parts = planDocumentPictures('pdf', scene, () => true);
    expect(parts).toHaveLength(1);
    expect(parts[0]?.bounds.y).toBeGreaterThan(800);
    expect(parts[0]?.hasAi).toBe(true);
  });
});

describe('sceneForPicture', () => {
  it('turns blocks into readable text and separates AI from user colors in ai mode', () => {
    const scene: SceneData = {
      ...createEmptyScene(),
      elements: {
        u1: stroke('u1', 0, 0, 'user'),
        a1: stroke('a1', 50, 0, 'ai'),
        b1: {
          id: 'b1',
          type: 'block',
          author: 'ai',
          createdAt: 0,
          x: 100,
          y: 0,
          width: 200,
          height: 80,
          data: { kind: 'markdown', title: 'Result', markdown: '42' },
        },
      },
      order: ['u1', 'a1', 'b1'],
    };

    const normal = sceneForPicture(scene, 'normal');
    expect(normal.elements.b1).toMatchObject({ type: 'text', text: 'Result\n42' });

    const aiView = sceneForPicture(scene, 'ai');
    const userStroke = aiView.elements.u1;
    const aiStroke = aiView.elements.a1;
    const aiBlock = aiView.elements.b1;
    expect(userStroke?.type === 'stroke' && aiStroke?.type === 'stroke').toBe(true);
    if (userStroke?.type === 'stroke' && aiStroke?.type === 'stroke' && aiBlock?.type === 'text') {
      expect(aiStroke.color).not.toBe(userStroke.color);
      expect(aiBlock.color).toBe(aiStroke.color);
    }
  });
});
