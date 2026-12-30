import { clamp } from '@/shared/lib/clamp';
import type { SnapshotRegionTag } from '../api';
import type { Projection } from '../engine/projection';
import { rectBottom, rectRight, rectsIntersect } from '../model/geometry';
import type { Rect, Size } from '../model/types';

export interface PositionedTag {
  tag: SnapshotRegionTag;
  box: Rect;
  labelBox: Rect;
}

const MINOR_STEP = 100;
const MAJOR_STEP = 200;
const MINOR_TICK = 6;
const MAJOR_TICK = 10;
const RULER_MARGIN = 16;
const TAG_HEIGHT = 15;
const TAG_PAD_X = 4;
const TAG_CHAR_WIDTH = 6.2;
const TAG_GAP = 2;

export function layoutRegionTags(
  tags: readonly SnapshotRegionTag[],
  projection: Projection,
  size: Size,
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

    const labelWidth = Math.ceil(tag.id.length * TAG_CHAR_WIDTH + TAG_PAD_X * 2);
    const maxX = Math.max(RULER_MARGIN, size.width - labelWidth - 28);
    const maxY = Math.max(RULER_MARGIN, size.height - TAG_HEIGHT - 18);
    const x = clamp(raw.x, RULER_MARGIN, maxX);
    const preferredY = raw.y - TAG_HEIGHT - TAG_GAP;
    let y = preferredY >= RULER_MARGIN ? preferredY : clamp(raw.y + TAG_GAP, RULER_MARGIN, maxY);

    let candidate: Rect = { x, y, width: labelWidth, height: TAG_HEIGHT };
    for (let step = 0; step < placed.length + 2; step += 1) {
      const hit = placed.find((other) => rectsIntersect(candidate, other));
      if (!hit) break;
      const below = rectBottom(hit) + TAG_GAP;
      if (below <= maxY) {
        y = below;
      } else {
        const right = rectRight(hit) + TAG_GAP;
        candidate = {
          x: clamp(right, RULER_MARGIN, maxX),
          y,
          width: labelWidth,
          height: TAG_HEIGHT,
        };
        continue;
      }
      candidate = { x, y, width: labelWidth, height: TAG_HEIGHT };
    }

    placed.push(candidate);
    results.push({ tag, box: raw, labelBox: candidate });
  }

  return results;
}

export function paintRuler(context: CanvasRenderingContext2D, width: number, height: number): void {
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.strokeStyle = 'rgba(71, 85, 105, 0.5)';
  context.lineWidth = 1;
  context.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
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
    if (isMajor && x + 28 < width) {
      drawHaloText(context, String(x), x + 3, 2, 'left');
      if (height > 60) {
        drawHaloText(context, String(x), x + 3, height - 14, 'left');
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
    if (isMajor && y + 14 < height) {
      drawHaloText(context, String(y), 3, y + 2, 'left');
      if (width > 60) {
        drawHaloText(context, String(y), width - 4, y + 2, 'right');
      }
    }
  }

  context.restore();
}

export function paintRegionTags(
  context: CanvasRenderingContext2D,
  tags: readonly SnapshotRegionTag[],
  projection: Projection,
  size: Size,
): void {
  const positioned = layoutRegionTags(tags, projection, size);
  if (positioned.length === 0) return;

  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.font = '600 11px system-ui, sans-serif';
  context.textBaseline = 'middle';

  for (const { tag, box, labelBox } of positioned) {
    const isFrame = tag.kind === 'frame';
    const isAi = tag.kind === 'ai';
    context.strokeStyle = isFrame
      ? 'rgba(14, 165, 233, 0.38)'
      : isAi
        ? 'rgba(16, 185, 129, 0.34)'
        : 'rgba(99, 102, 241, 0.28)';
    context.lineWidth = 1;
    context.setLineDash([4, 4]);
    context.strokeRect(
      Math.round(box.x) + 0.5,
      Math.round(box.y) + 0.5,
      Math.max(1, Math.round(box.width)),
      Math.max(1, Math.round(box.height)),
    );
    context.setLineDash([]);

    context.fillStyle = 'rgba(255, 255, 255, 0.88)';
    context.fillRect(labelBox.x, labelBox.y, labelBox.width, labelBox.height);
    context.strokeStyle = isFrame
      ? 'rgba(14, 165, 233, 0.65)'
      : isAi
        ? 'rgba(16, 185, 129, 0.65)'
        : 'rgba(99, 102, 241, 0.55)';
    context.strokeRect(
      labelBox.x + 0.5,
      labelBox.y + 0.5,
      Math.max(1, labelBox.width - 1),
      Math.max(1, labelBox.height - 1),
    );
    context.fillStyle = isFrame ? '#0369a1' : isAi ? '#047857' : '#4338ca';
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
  context.fillStyle = 'rgba(255, 255, 255, 0.85)';
  context.fillRect(boxX - 1, y - 1, width + 2, 12);
  context.textAlign = align;
  context.fillStyle = 'rgba(71, 85, 105, 0.78)';
  context.fillText(text, x, y);
}
