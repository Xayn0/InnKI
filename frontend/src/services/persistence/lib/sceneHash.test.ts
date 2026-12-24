import { describe, expect, it } from 'vitest';
import { createEmptyScene } from '@/features/canvas/model/types';
import { textElement } from '../testFixtures';
import { sceneHash } from './sceneHash';

describe('sceneHash', () => {
  it('matches equal scenes even when keys are inserted in different order', async () => {
    const a = {
      ...createEmptyScene('dots'),
      elements: { t1: textElement('t1', 'hello') },
      order: ['t1'],
    };
    const b = {
      order: ['t1'],
      paper: 'dots' as const,
      version: 1 as const,
      elements: { t1: { ...textElement('t1', 'hello'), groupId: undefined } },
    };
    expect(await sceneHash(a)).toBe(await sceneHash(b));
  });

  it('changes when content or paper style changes', async () => {
    const empty = createEmptyScene('dots');
    const grid = createEmptyScene('grid');
    const withText = { ...empty, elements: { a: textElement('a', 'x') }, order: ['a'] };
    expect(await sceneHash(empty)).not.toBe(await sceneHash(grid));
    expect(await sceneHash(empty)).not.toBe(await sceneHash(withText));
  });
});
