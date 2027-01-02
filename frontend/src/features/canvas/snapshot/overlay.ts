import { clamp } from '@/shared/lib/clamp';
import type { SnapshotRegionTag } from '../api';
import type { Projection } from '../engine/projection';
import { rectBottom, rectRight, rectsIntersect } from '../model/geometry';
import type { Point, Rect, Size } from '../model/types';

export interface PositionedTag {
  tag: SnapshotRegionTag;
  box: Rect;
  labelBox: Rect;
}

interface TagPalette {
  boxStroke: string;
  pillBorder: string;
  textColor: string;
}

const MINOR_STEP = 100;
const MAJOR_STEP = 200;
const MINOR_TICK = 6;
const MAJOR_TICK = 10;
const RULER_MARGIN = 26;
const TAG_HEIGHT = 18;
const TAG_PAD_X = 5;
const FALLBACK_CHAR_WIDTH = 7.4;
const TAG_GAP = 2;
const TAG_FONT = '700 12px ui-monospace, monospace';
const CROSSHAIR_ARM = 4;

const TAG_PALETTES: Record<SnapshotRegionTag['kind'], TagPalette> = {
  frame: {
    boxStroke: 'rgba(14, 165, 233, 0.42)',
    pillBorder: '#0284c7',
    textColor: '#0369a1',
  },
  divider: {
    boxStroke: 'rgba(100, 116, 139, 0.42)',
    pillBorder: '#475569',
    textColor: '#334155',
  },
  ink: {
    boxStroke: 'rgba(99, 102, 241, 0.34)',
    pillBorder: '#4f46e5',
    textColor: '#3730a3',
  },
  ai: {
    boxStroke: 'rgba(16, 185, 129, 0.38)',
    pillBorder: '#059669',
    textColor: '#047857',
  },
  block: {
    boxStroke: 'rgba(124, 58, 237, 0.38)',
    pillBorder: '#7c3aed',
    textColor: '#5b21b6',
  },
  text: {
    boxStroke: 'rgba(217, 119, 6, 0.38)',
    pillBorder: '#d97706',
    textColor: '#92400e',
  },
  image: {
    boxStroke: 'rgba(219, 39, 119, 0.38)',
    pillBorder: '#db2777',
    textColor: '#9d174d',
  },
  'pdf-page': {
    boxStroke: 'rgba(71, 85, 105, 0.32)',
    pillBorder: '#64748b',
    textColor: '#334155',
  },
  annotation: {
    boxStroke: 'rgba(220, 38, 38, 0.38)',
    pillBorder: '#dc2626',
    textColor: '#991b1b',
  },
  pending: {
    boxStroke: 'rgba(234, 88, 12, 0.45)',
    pillBorder: '#ea580c',
    textColor: '#9a3412',
  },
};

export function layoutRegionTags(
  tags: readonly SnapshotRegionTag[],
  projection: Projection,
  size: Size,
  measureWidth?: (text: string) => number,
): PositionedTag[] {
  const frame: Rect = { x: 0, y: 0, width: size.width, height: size.height };
  const placed: Rect[] = [];
  const results: PositionedTag[] = [];

  for (const tag of tags) {
    const raw: Rect = {
      x: (tag.bounds.x - projection.originX) * projection.scale,
      y: (tag.bounds.y - projection.originY) * projection.scale,
      width: tag.bounds.width * projection.scale,
      height: tag.bounds.height * projection.scale,
    };
    if (!rectsIntersect(raw, frame)) continue;

    const textWidth = measureWidth ? measureWidth(tag.id) : tag.id.length * FALLBACK_CHAR_WIDTH;
    const labelWidth = Math.ceil(textWidth + TAG_PAD_X * 2);
    const maxX = Math.max(RULER_MARGIN, size.width - labelWidth - RULER_MARGIN);
    const maxY = Math.max(RULER_MARGIN, size.height - TAG_HEIGHT - RULER_MARGIN);

    const leftX = clamp(raw.x, RULER_MARGIN, maxX);
    const rightX = clamp(rectRight(raw) - labelWidth, RULER_MARGIN, maxX);
    const aboveY = raw.y - TAG_HEIGHT - TAG_GAP;
    const topY = aboveY >= RULER_MARGIN ? aboveY : clamp(raw.y + TAG_GAP, RULER_MARGIN, maxY);
    const belowY = rectBottom(raw) + TAG_GAP;
    const bottomY =
      belowY <= maxY ? belowY : clamp(rectBottom(raw) - TAG_HEIGHT - TAG_GAP, RULER_MARGIN, maxY);

    const corners: Rect[] = [
      { x: leftX, y: topY, width: labelWidth, height: TAG_HEIGHT },
      { x: rightX, y: topY, width: labelWidth, height: TAG_HEIGHT },
      { x: leftX, y: bottomY, width: labelWidth, height: TAG_HEIGHT },
      { x: rightX, y: bottomY, width: labelWidth, height: TAG_HEIGHT },
    ];

    const freeCorner = corners.find((box) => !placed.some((other) => rectsIntersect(box, other)));
    let candidate: Rect;
    if (freeCorner) {
      candidate = freeCorner;
    } else {
      const visited = new Set<string>();
      let x = leftX;
      let y = topY;
      candidate = { x, y, width: labelWidth, height: TAG_HEIGHT };
      visited.add(`${Math.round(x)},${Math.round(y)}`);
      for (let step = 0; step < placed.length * 4 + 8; step += 1) {
        const hit = placed.find((other) => rectsIntersect(candidate, other));
        if (!hit) break;
        const moves: Point[] = [
          { x, y: rectBottom(hit) + TAG_GAP },
          { x: rectRight(hit) + TAG_GAP, y: topY },
          { x: hit.x - labelWidth - TAG_GAP, y: topY },
          { x, y: hit.y - TAG_HEIGHT - TAG_GAP },
        ].filter(
          (pos) => pos.x >= RULER_MARGIN && pos.x <= maxX && pos.y >= RULER_MARGIN && pos.y <= maxY,
        );
        const next = moves.find((pos) => !visited.has(`${Math.round(pos.x)},${Math.round(pos.y)}`));
        if (!next) break;
        x = next.x;
        y = next.y;
        visited.add(`${Math.round(x)},${Math.round(y)}`);
        candidate = { x, y, width: labelWidth, height: TAG_HEIGHT };
      }
      if (placed.some((other) => rectsIntersect(candidate, other))) {
        const stepX = Math.max(8, Math.round(labelWidth / 2));
        const stepY = TAG_HEIGHT + TAG_GAP;
        let found: Rect | null = null;
        for (let rowY = maxY; rowY >= RULER_MARGIN && !found; rowY -= stepY) {
          for (let colX = RULER_MARGIN; colX <= maxX; colX += stepX) {
            const probe: Rect = { x: colX, y: rowY, width: labelWidth, height: TAG_HEIGHT };
            if (!placed.some((other) => rectsIntersect(probe, other))) {
              found = probe;
              break;
            }
          }
        }
        if (found) candidate = found;
      }
    }

    placed.push(candidate);
    results.push({ tag, box: raw, labelBox: candidate });
  }

  return results;
}

export function paintRuler(context: CanvasRenderingContext2D, width: number, height: number): void {
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);

  context.strokeStyle = 'rgba(100, 116, 139, 0.18)';
  context.lineWidth = 1;
  context.setLineDash([4, 4]);
  for (let x = MAJOR_STEP; x < width; x += MAJOR_STEP) {
    context.beginPath();
    context.moveTo(x + 0.5, MAJOR_TICK);
    context.lineTo(x + 0.5, Math.max(MAJOR_TICK, height - MAJOR_TICK));
    context.stroke();
  }
  for (let y = MAJOR_STEP; y < height; y += MAJOR_STEP) {
    context.beginPath();
    context.moveTo(MAJOR_TICK, y + 0.5);
    context.lineTo(Math.max(MAJOR_TICK, width - MAJOR_TICK), y + 0.5);
    context.stroke();
  }
  context.setLineDash([]);

  context.strokeStyle = 'rgba(100, 116, 139, 0.34)';
  for (let x = MAJOR_STEP; x < width; x += MAJOR_STEP) {
    for (let y = MAJOR_STEP; y < height; y += MAJOR_STEP) {
      context.beginPath();
      context.moveTo(x + 0.5 - CROSSHAIR_ARM, y + 0.5);
      context.lineTo(x + 0.5 + CROSSHAIR_ARM, y + 0.5);
      context.moveTo(x + 0.5, y + 0.5 - CROSSHAIR_ARM);
      context.lineTo(x + 0.5, y + 0.5 + CROSSHAIR_ARM);
      context.stroke();
    }
  }

  context.strokeStyle = 'rgba(71, 85, 105, 0.5)';
  context.lineWidth = 1;
  context.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  context.textBaseline = 'top';

  for (let x = MINOR_STEP; x < width; x += MINOR_STEP) {
    const isMajor = x % MAJOR_STEP === 0;
    const len = isMajor ? MAJOR_TICK : MINOR_TICK;
    context.beginPath();
    context.moveTo(x + 0.5, 0);
    context.lineTo(x + 0.5, len);
    context.moveTo(x + 0.5, height);
    context.lineTo(x + 0.5, height - len);
    context.stroke();
    if (isMajor && x + 44 < width) {
      drawHaloText(context, String(x), x + 3, 2, 'left');
      if (height > 60) {
        drawHaloText(context, String(x), x + 3, height - 17, 'left');
      }
    }
  }

  for (let y = MINOR_STEP; y < height; y += MINOR_STEP) {
    const isMajor = y % MAJOR_STEP === 0;
    const len = isMajor ? MAJOR_TICK : MINOR_TICK;
    context.beginPath();
    context.moveTo(0, y + 0.5);
    context.lineTo(len, y + 0.5);
    context.moveTo(width, y + 0.5);
    context.lineTo(width - len, y + 0.5);
    context.stroke();
    if (isMajor && y + 20 < height) {
      drawHaloText(context, String(y), 3, y + 2, 'left');
      if (width > 80) {
        drawHaloText(context, String(y), width - 4, y + 2, 'right');
      }
    }
  }

  if (width > 120 && height > 60) {
    drawHaloText(context, '(0,0)', 3, 2, 'left');
    drawHaloText(context, `(${width},${height})`, width - 4, height - 17, 'right');
  }

  context.restore();
}

export function paintRegionTags(
  context: CanvasRenderingContext2D,
  tags: readonly SnapshotRegionTag[],
  projection: Projection,
  size: Size,
): void {
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.font = TAG_FONT;
  context.textBaseline = 'middle';

  const positioned = layoutRegionTags(
    tags,
    projection,
    size,
    (text) => context.measureText(text).width,
  );
  if (positioned.length === 0) {
    context.restore();
    return;
  }

  for (const { tag, box, labelBox } of positioned) {
    const palette = TAG_PALETTES[tag.kind];
    context.strokeStyle = palette.boxStroke;
    context.lineWidth = 1;
    context.setLineDash([4, 4]);
    context.strokeRect(
      Math.round(box.x) + 0.5,
      Math.round(box.y) + 0.5,
      Math.max(1, Math.round(box.width)),
      Math.max(1, Math.round(box.height)),
    );
    context.setLineDash([]);

    context.fillStyle = 'rgba(255, 255, 255, 0.94)';
    context.fillRect(labelBox.x, labelBox.y, labelBox.width, labelBox.height);
    context.strokeStyle = palette.pillBorder;
    context.lineWidth = 1.5;
    context.strokeRect(
      labelBox.x + 0.75,
      labelBox.y + 0.75,
      Math.max(1, labelBox.width - 1.5),
      Math.max(1, labelBox.height - 1.5),
    );
    context.fillStyle = palette.textColor;
    context.fillText(tag.id, labelBox.x + TAG_PAD_X, labelBox.y + labelBox.height / 2 + 0.5);
  }

  context.restore();
}

function drawHaloText(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  align: CanvasTextAlign,
): void {
  const width = context.measureText(text).width;
  const boxX = align === 'right' ? x - width : x;
  context.fillStyle = 'rgba(255, 255, 255, 0.88)';
  context.fillRect(boxX - 1, y - 1, width + 2, 15);
  context.textAlign = align;
  context.fillStyle = 'rgba(71, 85, 105, 0.82)';
  context.fillText(text, x, y);
}
