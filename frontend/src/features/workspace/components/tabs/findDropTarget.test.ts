import { describe, expect, it } from 'vitest';
import { dropPosition } from './findDropTarget';

describe('dropPosition', () => {
  const tabs = [
    { groupId: 'group-1', index: 0, left: 0, width: 100 },
    { groupId: 'group-1', index: 1, left: 100, width: 100 },
    // Narrow screens list the second group's tabs in the same strip.
    { groupId: 'group-2', index: 0, left: 200, width: 100 },
  ];

  it.each([
    [10, 'group-1', 0],
    [60, 'group-1', 1],
    [140, 'group-1', 1],
    [160, 'group-2', 0],
    [400, 'group-2', 1],
  ])('at x = %i lands in %s at %i', (x, groupId, index) => {
    expect(dropPosition(tabs, x)).toEqual({ groupId, index });
  });

  it('has no position in an empty strip', () => {
    expect(dropPosition([], 10)).toBeNull();
  });
});
