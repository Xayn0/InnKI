/**
 * Finds out how big a block is before it is on the canvas, by rendering it offscreen.
 * The placement algorithm needs the size to find a free spot.
 */
import type { CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { WidthHint } from '@/features/ai/protocol';
import type { BlockData, Size } from '@/features/canvas/model/types';
import { clamp } from '@/shared/lib/clamp';
import { BLOCK_WIDTHS } from '../blockWidths';
import { BlockFrame, FRAME_WIDTH } from '../components/BlockFrame';
import { drawGraph } from '../graph/drawGraph';
import { loadRichText } from '../richText/loadRichText';

/** One step beyond "wide", for tables and matrices that would otherwise get tiny. */
const EXTRA_WIDE = 1000;
const MIN_WIDTH = 120;
/** Shrinking wide content up to here looks better than a wider block. */
const COMFORTABLE_SCALE = 0.85;

type Measure = (width: number, style?: CSSProperties) => Size & { scale: number };

/**
 * The best size for a new block: as wide as the hint suggests, but no wider than its content
 * needs, and wider if the content would otherwise have to shrink a lot.
 */
export async function sizeBlock(data: BlockData, hint: WidthHint = 'medium'): Promise<Size> {
  return withOffscreenBlock(data, (measure) => {
    const width = chooseWidth(data, hint, measure);
    return { width, height: measure(width).height };
  });
}

/**
 * The different sizes that a block can have, given how wide it may get at most. Leaves out widths at
 * which its content would shrink a lot, unless there are no others. Mounts the block only once, so
 * frame-fitting can compare many wrappings.
 */
export async function sizeBlockAt(data: BlockData, maxWidths: readonly number[]): Promise<Size[]> {
  return withOffscreenBlock(data, (measure) => {
    if (data.kind !== 'markdown') {
      const width = chooseWidth(data, 'medium', measure);
      return [{ width, height: measure(width).height }];
    }
    const comfortable = maxWidths.filter(
      (maxWidth) => measure(maxWidth).scale >= COMFORTABLE_SCALE,
    );
    const widths = (comfortable.length > 0 ? comfortable : maxWidths).map((maxWidth) => {
      const natural = measure(maxWidth, { width: 'max-content', maxWidth }).width;
      return clamp(natural, Math.min(MIN_WIDTH, maxWidth), maxWidth);
    });
    // Content that needs less room than it may take is as wide at each of the larger widths.
    return [...new Set(widths)].map((width) => ({ width, height: measure(width).height }));
  });
}

function chooseWidth(data: BlockData, hint: WidthHint, measure: Measure): number {
  switch (data.kind) {
    case 'plot':
      return BLOCK_WIDTHS.medium;
    case 'graph': {
      const natural = Math.ceil(drawGraph(data.graph).extent.width + FRAME_WIDTH);
      return clamp(natural, BLOCK_WIDTHS.narrow, EXTRA_WIDE);
    }
    case 'markdown': {
      const widths = [BLOCK_WIDTHS[hint], ...Object.values(BLOCK_WIDTHS), EXTRA_WIDE]
        .filter((width) => width >= BLOCK_WIDTHS[hint])
        .toSorted((a, b) => a - b);
      const maxWidth =
        widths.find((width) => measure(width).scale >= COMFORTABLE_SCALE) ?? EXTRA_WIDE;
      const natural = measure(maxWidth, { width: 'max-content', maxWidth }).width;
      return clamp(natural, MIN_WIDTH, maxWidth);
    }
  }
}

async function withOffscreenBlock<T>(data: BlockData, run: (measure: Measure) => T): Promise<T> {
  const container = document.createElement('div');
  container.inert = true;
  container.style.cssText =
    'position:absolute;top:0;left:0;width:max-content;visibility:hidden;pointer-events:none;';
  // Zero-sized and clipped, so that the hidden block cannot make the page scrollable.
  const clip = document.createElement('div');
  clip.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;overflow:hidden;';
  clip.append(container);
  document.body.append(clip);
  const root = createRoot(container);

  let renders = 0;
  const measure: Measure = (width, style) => {
    // A new key mounts a fresh block, which fits its content to the new width right away.
    flushSync(() =>
      root.render(<BlockFrame key={renders++} data={data} width={width} style={style} />),
    );
    const scales = [...container.querySelectorAll<HTMLElement>('[data-scale]')].map((element) =>
      Number(element.dataset.scale),
    );
    // Not offsetWidth: rounding a fraction down would make the last word wrap.
    const { width: actualWidth, height } = container.getBoundingClientRect();
    return {
      width: Math.ceil(actualWidth),
      height: Math.ceil(height),
      scale: Math.min(1, ...scales),
    };
  };

  try {
    // Waiting also takes us out of the React effect we may be called from. flushSync has no effect
    // inside one.
    await loadRichText();
    // The first render makes the browser load the fonts the block needs. Measure after that.
    measure(BLOCK_WIDTHS.medium);
    await document.fonts?.ready;
    return run(measure);
  } finally {
    root.unmount();
    clip.remove();
  }
}
