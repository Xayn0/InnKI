import { describe, expect, it } from 'vitest';
import { rectsIntersect } from '../model/geometry';
import { layoutRegionTags } from './overlay';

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
      expect(labelBox.x).toBeGreaterThanOrEqual(16);
      expect(labelBox.y).toBeGreaterThanOrEqual(16);
      expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(600);
      expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(400);
    }
    expect(rectsIntersect(laidOut[0]!.labelBox, laidOut[1]!.labelBox)).toBe(false);
    expect(laidOut[2]!.labelBox.y).toBeLessThan(200);
  });
});
