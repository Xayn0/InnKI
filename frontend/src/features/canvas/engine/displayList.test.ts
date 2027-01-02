import { describe, expect, it } from 'vitest';
import type { PreviewItem } from '../api';
import type { SceneData } from '../model/types';
import { IDLE, type Interaction } from '../state/viewStore';
import { blockOf, pageOf, sceneOf, strokeInRect } from '../testing/fixtures';
import { buildDisplayList, FADED_OPACITY, GHOST_OPACITY } from './displayList';

const camera = { x: 0, y: 0, zoom: 1 };
const viewport = { width: 1000, height: 800 };
const near = strokeInRect('near', { x: 100, y: 100, width: 50, height: 20 });
const far = strokeInRect('far', { x: 5000, y: 100, width: 50, height: 20 });

function show(
  scene: SceneData,
  options: { interaction?: Interaction; preview?: PreviewItem[]; selection?: string[] } = {},
) {
  const { interaction = IDLE, preview = [], selection = [] } = options;
  return buildDisplayList({ scene, preview, selection }, { camera, viewport, interaction });
}

describe('buildDisplayList', () => {
  it('skips what is off screen', () => {
    expect(show(sceneOf(near, far)).map((item) => item.element.id)).toEqual(['near']);
  });

  it('shows proposals as ghosts and fades what they replace', () => {
    const ghost = blockOf('ghost', { x: 200, y: 100, width: 100, height: 50 });
    const preview = [{ proposalId: 'p', elements: [ghost], replacesIds: ['near'] }];
    expect(show(sceneOf(near), { preview })).toMatchObject([
      { element: { id: 'near' }, opacity: FADED_OPACITY },
      { element: { id: 'ghost' }, opacity: GHOST_OPACITY },
    ]);
  });

  it('fades what the eraser has touched', () => {
    const interaction: Interaction = {
      kind: 'erasing',
      ids: new Set(['near']),
      at: { x: 0, y: 0 },
      radius: 8,
    };
    expect(show(sceneOf(near), { interaction })[0]?.opacity).toBe(FADED_OPACITY);
  });

  it('draws dragged elements at their offset, even when they come from off screen', () => {
    const interaction: Interaction = { kind: 'moving', offset: { x: -4900, y: 10 } };
    const items = show(sceneOf(near, far), { interaction, selection: ['far'] });
    expect(items).toMatchObject([
      { element: { id: 'near' }, at: { x: 100, y: 100 } },
      { element: { id: 'far' }, at: { x: 100, y: 110 } },
    ]);
  });

  it('keeps the original element reference and sets scale during live resize', () => {
    const interaction: Interaction = {
      kind: 'resizing',
      corner: 'se',
      origin: { x: 100, y: 100, width: 50, height: 20 },
      anchor: { x: 100, y: 100 },
      scale: 2,
    };
    const [item] = show(sceneOf(near), { interaction, selection: ['near'] });
    expect(item?.element).toBe(near);
    expect(item?.at).toEqual({ x: 100, y: 100 });
    expect(item?.scale).toBe(2);
    expect(item?.bounds.width).toBeGreaterThan(near.width * 1.9);

    const smallResize: Interaction = {
      kind: 'resizing',
      corner: 'se',
      origin: { x: 100, y: 100, width: 50, height: 20 },
      anchor: { x: 100, y: 100 },
      scale: 0.2,
    };
    const [shrunk] = show(sceneOf(near), { interaction: smallResize, selection: ['near'] });
    expect(shrunk?.bounds.width).toBeGreaterThanOrEqual(near.width * 0.2 + 7);
    expect(shrunk?.bounds.x).toBeLessThanOrEqual(100 - 3.5);
  });

  it('knows which ink lies on a PDF page', () => {
    const page = pageOf('page', { x: 0, y: 0, width: 300, height: 400 });
    const beside = strokeInRect('beside', { x: 500, y: 100, width: 20, height: 20 });
    const items = show(sceneOf(page, near, beside));
    expect(items.map((item) => [item.element.id, item.onPage])).toEqual([
      ['page', true],
      ['near', true],
      ['beside', false],
    ]);
  });
});
