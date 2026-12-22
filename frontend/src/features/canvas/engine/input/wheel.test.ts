import { describe, expect, it } from 'vitest';
import { interpretWheel } from './wheel';

const wheel = {
  deltaX: 0,
  deltaY: 0,
  deltaMode: 0,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
};

describe('interpretWheel', () => {
  it('pans on both axes', () => {
    expect(interpretWheel({ ...wheel, deltaX: 12, deltaY: 30 })).toEqual({
      kind: 'pan',
      delta: { x: -12, y: -30 },
    });
  });

  it('pans sideways with shift', () => {
    expect(interpretWheel({ ...wheel, deltaY: 30, shiftKey: true })).toEqual({
      kind: 'pan',
      delta: { x: -30, y: 0 },
    });
  });

  it('treats line-based wheels (Firefox) like pixel-based ones', () => {
    expect(interpretWheel({ ...wheel, deltaX: 1, deltaY: 3, deltaMode: 1 })).toEqual({
      kind: 'pan',
      delta: { x: -20, y: -60 },
    });
  });

  it('follows a trackpad pinch and limits a mouse wheel notch', () => {
    const pinch = interpretWheel({ ...wheel, deltaY: -10, ctrlKey: true });
    expect(pinch.kind === 'zoom' && pinch.factor).toBeCloseTo(Math.exp(0.1));
    const notch = interpretWheel({ ...wheel, deltaY: 120, ctrlKey: true });
    expect(notch.kind === 'zoom' && notch.factor).toBeCloseTo(Math.exp(-0.2));
  });
});
