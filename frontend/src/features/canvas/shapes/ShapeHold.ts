import type { StrokeStyle } from '../model/stroke';
import type { Point } from '../model/types';
import { adjustShape } from './adjustShape';
import { recognizeShape } from './recognizeShape';
import { shapeToPoints } from './renderShape';
import type { CleanShape, SnappedShape } from './types';

const HOLD_DELAY_MS = 600;

const HOLD_SLOP_PX = 6;
const HOLD_SLOP_SQ = HOLD_SLOP_PX * HOLD_SLOP_PX;

const TIMER_SLACK_MS = 5;

export interface CleanStroke {
  points: number[];
  style: StrokeStyle;
}

export interface StrokeSource {
  points: readonly number[];
  style: StrokeStyle;
  zoom: number;
}

export class ShapeHold {
  private readonly read: () => StrokeSource | null;
  private readonly onChange: (stroke: CleanStroke) => void;
  private active = false;
  private anchorX = 0;
  private anchorY = 0;
  private since = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private snapped: SnappedShape | null = null;
  private current: CleanStroke | null = null;
  private dragging = false;

  constructor(read: () => StrokeSource | null, onChange: (stroke: CleanStroke) => void) {
    this.read = read;
    this.onChange = onChange;
  }

  get stroke(): CleanStroke | null {
    return this.current;
  }

  start(screen: Point): void {
    this.cancel();
    this.active = true;
    this.anchorX = screen.x;
    this.anchorY = screen.y;
    this.since = Date.now();
    this.schedule(HOLD_DELAY_MS);
  }

  move(tip: { screen: Point; world: Point }): boolean {
    if (!this.active) return false;
    if (this.snapped) {
      this.adjust(tip);
      return true;
    }
    if (this.withinSlop(tip.screen)) return false;
    this.anchorX = tip.screen.x;
    this.anchorY = tip.screen.y;
    this.since = Date.now();

    if (this.timer === null) this.schedule(HOLD_DELAY_MS);
    return false;
  }

  cancel(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.active = false;
    this.snapped = null;
    this.current = null;
    this.dragging = false;
  }

  private schedule(delay: number): void {
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.active || this.snapped) return;
      const remaining = HOLD_DELAY_MS - (Date.now() - this.since);
      if (remaining > TIMER_SLACK_MS) this.schedule(remaining);
      else this.trySnap();
    }, delay);
  }

  private trySnap(): void {
    const source = this.read();
    if (!source || source.points.length < 6) return;
    const shape = recognizeShape(source.points, source.zoom);
    if (!shape) return;
    const x = source.points.at(-3);
    const y = source.points.at(-2);
    if (x === undefined || y === undefined) return;
    this.snapped = { initial: shape, holdPoint: { x, y } };
    this.dragging = false;
    this.emit(shape, { ...source.style, simulatePressure: false });
  }

  private adjust(tip: { screen: Point; world: Point }): void {
    if (!this.snapped || !this.current) return;
    if (!this.dragging) {
      if (this.withinSlop(tip.screen)) return;
      this.dragging = true;
    }
    this.emit(adjustShape(this.snapped, tip.world), this.current.style);
  }

  private emit(shape: CleanShape, style: StrokeStyle): void {
    this.current = { points: shapeToPoints(shape, style.size), style };
    this.onChange(this.current);
  }

  private withinSlop(screen: Point): boolean {
    const dx = screen.x - this.anchorX;
    const dy = screen.y - this.anchorY;
    return dx * dx + dy * dy <= HOLD_SLOP_SQ;
  }
}
