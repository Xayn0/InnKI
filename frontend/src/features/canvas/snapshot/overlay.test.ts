import { describe, expect, it, vi } from 'vitest';
import { rectsIntersect } from '../model/geometry';
import { layoutRegionTags, paintRuler } from './overlay';

describe('layoutRegionTags', () => {
  it('places visible tags inside the snapshot bounds and separates colliding pills', () => {
    const tags = [
      { id: 'ink-1', bounds: { x: 10, y: 10, width: 100, height: 60 }, kind: 'ink' as const },
      { id: 'ink-2', bounds: { x: 12, y: 12, width: 100, height: 60 }, kind: 'ink' as const },
      { id: 'ink-3', bounds: { x: 900, y: 900, width: 40, height: 40 }, kind: 'ink' as const },
      { id: 'frame-1', bounds: { x: 300, y: 200, width: 160, height: 90 }, kind: 'frame' as const },
    ];
    const laidOut = layoutRegionTags(
      tags,
      { originX: 0, originY: 0, scale: 1 },
      { width: 600, height: 400 },
    );

    expect(laidOut.map((item) => item.tag.id)).toEqual(['ink-1', 'ink-2', 'frame-1']);
    for (const { labelBox } of laidOut) {
      expect(labelBox.x).toBeGreaterThanOrEqual(22);
      expect(labelBox.y).toBeGreaterThanOrEqual(22);
      expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(600 - 22);
      expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(400 - 22);
    }
    expect(rectsIntersect(laidOut[0]!.labelBox, laidOut[1]!.labelBox)).toBe(false);
    expect(laidOut[2]!.labelBox.y).toBeLessThan(200);
  });

  it('tries 4 corner anchors and avoids x-reset collisions when cascading near the bottom edge', () => {
    const tags = Array.from({ length: 6 }, (_, i) => ({
      id: `pending-${i + 1}`,
      bounds: { x: 40, y: 310, width: 140, height: 60 },
      kind: 'pending' as const,
    }));
    const laidOut = layoutRegionTags(
      tags,
      { originX: 0, originY: 0, scale: 1 },
      { width: 600, height: 400 },
      (text) => text.length * 8,
    );

    expect(laidOut).toHaveLength(6);
    for (let i = 0; i < laidOut.length; i += 1) {
      for (let j = i + 1; j < laidOut.length; j += 1) {
        expect(rectsIntersect(laidOut[i]!.labelBox, laidOut[j]!.labelBox)).toBe(false);
      }
    }
  });

  it('separates colliding right-edge pending tags without looping back onto an occupied slot', () => {
    const tags = Array.from({ length: 3 }, (_, i) => ({
      id: `pending-${i + 1}`,
      bounds: { x: 360, y: 370, width: 140, height: 30 },
      kind: 'pending' as const,
    }));
    const laidOut = layoutRegionTags(
      tags,
      { originX: 0, originY: 0, scale: 1 },
      { width: 600, height: 400 },
      (text) => text.length * 8,
    );

    expect(laidOut).toHaveLength(3);
    for (let i = 0; i < laidOut.length; i += 1) {
      for (let j = i + 1; j < laidOut.length; j += 1) {
        expect(rectsIntersect(laidOut[i]!.labelBox, laidOut[j]!.labelBox)).toBe(false);
      }
    }
  });
});

describe('paintRuler', () => {
  it('paints 200px dashed reference gridlines, crosshairs, and corner coordinate readouts', () => {
    const texts: string[] = [];
    const dashes: number[][] = [];
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      setTransform: vi.fn(),
      setLineDash: vi.fn((pattern: number[]) => dashes.push([...pattern])),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fillRect: vi.fn(),
      measureText: vi.fn((text: string) => ({ width: text.length * 6 })),
      fillText: vi.fn((text: string) => texts.push(text)),
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 1,
      font: '',
      textBaseline: 'top',
      textAlign: 'left',
    } as unknown as CanvasRenderingContext2D;

    paintRuler(ctx, 600, 400);

    expect(dashes).toContainEqual([4, 4]);
    expect(texts).toContain('(0,0)');
    expect(texts).toContain('(600,400)');
    expect(texts).toContain('200');
  });
});
