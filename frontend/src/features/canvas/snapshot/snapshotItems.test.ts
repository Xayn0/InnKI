import { describe, expect, it } from 'vitest';
import type { PreviewItem } from '../api';
import { blockOf, sceneOf, strokeInRect } from '../testing/fixtures';
import { snapshotItems } from './snapshotItems';

const REGION = { x: 0, y: 0, width: 500, height: 500 };
const ink = strokeInRect('ink', { x: 10, y: 10, width: 40, height: 20 });
const block = blockOf('block', { x: 100, y: 10, width: 80, height: 40 });

function show(proposal: Pick<PreviewItem, 'elements' | 'replacesIds'>) {
  return snapshotItems(sceneOf(ink, block), [{ proposalId: 'p', ...proposal }], REGION);
}

describe('snapshotItems', () => {
  it('shows a pending result like the rest of the content', () => {
    const added = strokeInRect('new', { x: 10, y: 100, width: 40, height: 20 });
    const items = show({ elements: [added], replacesIds: [] });
    expect(items.map(({ element, opacity }) => [element.id, opacity])).toEqual([
      ['ink', 1],
      ['block', 1],
      ['new', 1],
    ]);
  });

  it('shows only the new version of an edited block', () => {
    const edited = { ...block, width: 120 };
    const items = show({ elements: [edited], replacesIds: ['block'] });
    expect(items.map(({ element }) => element)).toEqual([ink, edited]);
  });

  it('fades an original only where new handwriting covers it', () => {
    const typed = blockOf('typed', { x: 10, y: 10, width: 80, height: 40 });
    const written = strokeInRect('written', { x: 10, y: 10, width: 40, height: 20 });
    expect(show({ elements: [typed], replacesIds: ['ink'] })[0]?.opacity).toBe(1);
    expect(show({ elements: [written], replacesIds: ['ink'] })[0]?.opacity).toBeLessThan(0.5);
  });
});
