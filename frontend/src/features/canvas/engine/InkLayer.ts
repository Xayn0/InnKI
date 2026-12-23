/**
 * Keeps the ink canvas up to date while painting as little as possible.
 *
 * Filling strokes is by far the slowest thing the canvas does: a dense page of 1,000 takes about
 * 60 ms on an integrated GPU, while moving existing pixels is nearly free. Therefore:
 *   - panning scrolls the bitmap and paints only the strips that come into view;
 *   - a new stroke is painted over what is there, so writing on a full page is as fast as on an
 *     empty one, and any other change repaints only the area around it;
 *   - zooming a dense page stretches the bitmap and repaints it sharply once the zoom rests.
 */
import { inflateRect, rectsIntersect } from '../model/geometry';
import type { Rect } from '../model/types';
import { changedArea, exposedStrips, strokesOnTop } from './damage';
import { paintMarks, paintSelectionHalo, type MarkItem } from './paintMarks';
import type { ColorResolver } from './palette';
import { applyProjection, type Projection } from './projection';

export interface InkFrame {
  items: readonly MarkItem[];
  projection: Projection;
  /** Device pixels per CSS pixel. */
  pixelRatio: number;
  resolveColor: ColorResolver;
  haloColor: string;
}

/** Up to this many marks can be repainted on every frame of a pinch. */
const MAX_MARKS_PER_ZOOM_FRAME = 120;
/** A zoom counts as resting after this long without another step. */
const ZOOM_REST_MS = 120;

export class InkLayer {
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly requestPaint: () => void;
  /** What the bitmap currently shows, or null when it has to be painted from scratch. */
  private painted: Pick<InkFrame, 'items' | 'projection'> | null = null;
  private restTimer = 0;
  /** The scale the bitmap is currently stretched to, or null while it is sharp. */
  private stretchedScale: number | null = null;

  /** `requestPaint` is called when the layer wants another frame by itself. */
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

  /** Forces a full repaint, e.g. after a resize or a theme change. */
  reset(): void {
    this.painted = null;
  }

  /** `contentChanged` is false when only the camera moved, which saves comparing all items. */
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

  /** Moves the existing pixels to where the camera now shows them; returns what is missing. */
  private scroll(from: Projection, to: Projection): Rect[] {
    const shift = {
      x: Math.round((from.originX - to.originX) * to.scale),
      y: Math.round((from.originY - to.originY) * to.scale),
    };
    if (shift.x === 0 && shift.y === 0) return [];
    this.context.setTransform(1, 0, 0, 1, 0, 0);
    // "copy" replaces all pixels, so nothing of the old position remains.
    this.context.globalCompositeOperation = 'copy';
    this.context.drawImage(this.canvas, shift.x, shift.y);
    this.context.globalCompositeOperation = 'source-over';
    return exposedStrips(shift, this.canvas);
  }

  /** Clears a rect given in whole device pixels and paints everything that reaches into it. */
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

  /** Shows the old bitmap scaled to the new camera. Slightly blurred, but keeps up with fingers. */
  private stretch(from: Projection, { projection: to, pixelRatio }: InkFrame): void {
    const x = ((from.originX - to.originX) * to.scale) / pixelRatio;
    const y = ((from.originY - to.originY) * to.scale) / pixelRatio;
    this.canvas.style.transform = `translate(${x}px, ${y}px) scale(${to.scale / from.scale})`;
    // Panning on after a pinch must not postpone the sharp repaint.
    if (to.scale === this.stretchedScale) return;
    this.stretchedScale = to.scale;
    clearTimeout(this.restTimer);
    this.restTimer = window.setTimeout(() => {
      this.reset();
      this.requestPaint();
    }, ZOOM_REST_MS);
  }
}

/** The whole device pixels covering a world rect, with one spare for antialiased edges. */
function toPixels(rect: Rect, { originX, originY, scale }: Projection): Rect {
  const x = Math.floor((rect.x - originX) * scale);
  const y = Math.floor((rect.y - originY) * scale);
  const right = Math.ceil((rect.x + rect.width - originX) * scale);
  const bottom = Math.ceil((rect.y + rect.height - originY) * scale);
  return inflateRect({ x, y, width: right - x, height: bottom - y }, 1);
}
