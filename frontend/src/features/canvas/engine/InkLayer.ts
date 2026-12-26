import { inflateRect, rectsIntersect } from '../model/geometry';
import type { Rect } from '../model/types';
import { changedArea, exposedStrips, strokesOnTop } from './damage';
import { paintMarks, paintSelectionHalo, type MarkItem } from './paintMarks';
import type { ColorResolver } from './palette';
import { applyProjection, type Projection } from './projection';

export interface InkFrame {
  items: readonly MarkItem[];
  projection: Projection;

  pixelRatio: number;
  resolveColor: ColorResolver;
  haloColor: string;
}

const MAX_MARKS_PER_ZOOM_FRAME = 120;

const ZOOM_REST_MS = 120;

export class InkLayer {
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly requestPaint: () => void;

  private painted: Pick<InkFrame, 'items' | 'projection'> | null = null;
  private restTimer = 0;

  private stretchedScale: number | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    context: CanvasRenderingContext2D,
    requestPaint: () => void,
  ) {
    this.canvas = canvas;
    this.context = context;
    this.requestPaint = requestPaint;
  }

  dispose(): void {
    clearTimeout(this.restTimer);
  }

  reset(): void {
    this.painted = null;
  }

  paint(frame: InkFrame, contentChanged: boolean): void {
    const { painted } = this;
    const isZooming = painted !== null && painted.projection.scale !== frame.projection.scale;
    if (isZooming && !contentChanged && frame.items.length > MAX_MARKS_PER_ZOOM_FRAME) {
      this.stretch(painted.projection, frame);
      return;
    }
    clearTimeout(this.restTimer);
    this.stretchedScale = null;
    this.canvas.style.transform = '';
    if (!painted || isZooming) {
      this.repaint({ x: 0, y: 0, width: this.canvas.width, height: this.canvas.height }, frame);
    } else {
      const strips = this.scroll(painted.projection, frame.projection);
      for (const strip of strips) this.repaint(strip, frame);
      if (contentChanged) this.showChanges(painted.items, frame, strips.length > 0);
    }
    this.painted = { items: frame.items, projection: frame.projection };
  }

  private showChanges(before: readonly MarkItem[], frame: InkFrame, hasMoved: boolean): void {
    const added = hasMoved ? null : strokesOnTop(before, frame.items);
    if (added) {
      paintMarks(this.context, frame.projection, added, frame.resolveColor);
      return;
    }
    const area = changedArea(before, frame.items);
    if (area) this.repaint(toPixels(area, frame.projection), frame);
  }

  private scroll(from: Projection, to: Projection): Rect[] {
    const shift = {
      x: Math.round((from.originX - to.originX) * to.scale),
      y: Math.round((from.originY - to.originY) * to.scale),
    };
    if (shift.x === 0 && shift.y === 0) return [];
    this.context.setTransform(1, 0, 0, 1, 0, 0);

    this.context.globalCompositeOperation = 'copy';
    this.context.drawImage(this.canvas, shift.x, shift.y);
    this.context.globalCompositeOperation = 'source-over';
    return exposedStrips(shift, this.canvas);
  }

  private repaint(rect: Rect, { items, projection, resolveColor, haloColor }: InkFrame): void {
    const { context } = this;
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.beginPath();
    context.rect(rect.x, rect.y, rect.width, rect.height);
    context.clip();
    context.clearRect(rect.x, rect.y, rect.width, rect.height);
    applyProjection(context, projection);
    const touched = items.filter((item) => rectsIntersect(toPixels(item.bounds, projection), rect));
    paintSelectionHalo(context, projection, touched, haloColor);
    paintMarks(context, projection, touched, resolveColor);
    context.restore();
  }

  private stretch(from: Projection, { projection: to, pixelRatio }: InkFrame): void {
    const x = ((from.originX - to.originX) * to.scale) / pixelRatio;
    const y = ((from.originY - to.originY) * to.scale) / pixelRatio;
    this.canvas.style.transform = `translate(${x}px, ${y}px) scale(${to.scale / from.scale})`;

    if (to.scale === this.stretchedScale) return;
    this.stretchedScale = to.scale;
    clearTimeout(this.restTimer);
    this.restTimer = window.setTimeout(() => {
      this.reset();
      this.requestPaint();
    }, ZOOM_REST_MS);
  }
}

function toPixels(rect: Rect, { originX, originY, scale }: Projection): Rect {
  const x = Math.floor((rect.x - originX) * scale);
  const y = Math.floor((rect.y - originY) * scale);
  const right = Math.ceil((rect.x + rect.width - originX) * scale);
  const bottom = Math.ceil((rect.y + rect.height - originY) * scale);
  return inflateRect({ x, y, width: right - x, height: bottom - y }, 1);
}
