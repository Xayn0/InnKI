/**
 * Public API of the blocks feature (rich content rendered on the canvas). See ARCHITECTURE.md §3.2.
 *
 * CONTRACT STUB: replaced by the blocks owner with real renderers (Markdown+KaTeX, graph, plot).
 */
import type { ReactNode } from 'react';
import type { WidthHint } from '@/features/ai/protocol';
import type { BlockData, BlockElement, Size } from '@/features/canvas/model/types';

/** Block widths in world units for each width hint. */
export const BLOCK_WIDTHS: Record<WidthHint, number> = { narrow: 280, medium: 420, wide: 640 };

export interface BlockViewProps {
  element: BlockElement;
  /** Render as a pending AI proposal (dashed violet outline, translucent). */
  ghost?: boolean;
}

/** stub */
export function BlockView(_props: BlockViewProps): ReactNode {
  return null;
}

/** stub: measures the rendered size of a block at `width` world units. */
export async function measureBlock(_data: BlockData, width: number): Promise<Size> {
  return { width, height: 120 };
}
