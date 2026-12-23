import type { WidthHint } from '@/features/ai/protocol';

/** Block widths in world units for each width hint. */
export const BLOCK_WIDTHS: Record<WidthHint, number> = { narrow: 320, medium: 480, wide: 720 };
