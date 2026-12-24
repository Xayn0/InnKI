import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { BlockElement } from '@/features/canvas/model/types';
import { BlockView } from './BlockView';

const block: BlockElement = {
  id: 'block',
  type: 'block',
  author: 'ai',
  createdAt: 0,
  x: 0,
  y: 0,
  width: 480,
  height: 100,
  data: { kind: 'markdown', markdown: 'So $n$ is even.' },
};

function frameOf(element: BlockElement): HTMLElement {
  return render(<BlockView element={element} />).container.firstElementChild as HTMLElement;
}

it('shows a block of version 1.0 at its own width', () => {
  expect(frameOf(block).getAttribute('style')).toBe('width: 480px;');
});

it('lays a large block out like a usual one, and enlarges it', () => {
  const { style } = frameOf({ ...block, width: 6 * 480, height: 600, scale: 6 });
  expect(style.width).toBe('480px');
  expect(style.transform).toBe('scale(6)');
});
