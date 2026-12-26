import { assertNever } from '@/shared/lib/assert';
import type { PaperStyle, Size } from '../model/types';
import type { Projection } from './projection';

export interface PaperColors {
  paper: string;
  pattern: string;
}

const SPACING = 24;

const MIN_SPACING_PX = 12;

export function paintPaper(
  context: CanvasRenderingContext2D,
  size: Size,
  projection: Projection,
  style: PaperStyle,
  colors: PaperColors,
  pixelRatio: number,
): void {
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = colors.paper;
  context.fillRect(0, 0, size.width, size.height);

  let spacing = SPACING * projection.scale;
  while (spacing < MIN_SPACING_PX * pixelRatio) spacing *= 2;
  const xs = gridPositions(projection.originX * projection.scale, spacing, size.width);
  const ys = gridPositions(projection.originY * projection.scale, spacing, size.height);
  const line = Math.max(1, Math.round(pixelRatio));

  context.fillStyle = colors.pattern;
  switch (style) {
    case 'blank':
      return;
    case 'dots': {
      const dot = Math.max(2, Math.round(1.6 * pixelRatio));
      for (const x of xs) for (const y of ys) context.fillRect(x, y, dot, dot);
      break;
    }
    case 'grid':
      for (const x of xs) context.fillRect(x, 0, line, size.height);
      for (const y of ys) context.fillRect(0, y, size.width, line);
      break;
    case 'lines':
      for (const y of ys) context.fillRect(0, y, size.width, line);
      break;
    default:
      assertNever(style);
  }
}

function gridPositions(origin: number, spacing: number, length: number): number[] {
  const positions: number[] = [];
  const first = Math.floor(origin / spacing) * spacing - origin;
  for (let position = first; position < length; position += spacing) {
    positions.push(Math.round(position));
  }
  return positions;
}
