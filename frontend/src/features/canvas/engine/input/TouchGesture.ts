import { distance } from '../../model/geometry';
import type { Point } from '../../model/types';

export interface GestureMove {
  pan: Point;

  center: Point;
  scale: number;
}

export type GestureEnd =
  { kind: 'tap'; fingers: number; at: Point } | { kind: 'release'; velocity: Point };

interface Touch {
  start: Point;
  current: Point;
}

const TAP_SLOP_PX = 9;
const TAP_MAX_MS = 280;

const TAP_LANDING_MS = 90;

const VELOCITY_WINDOW_MS = 80;

export class TouchGesture {
  private touches = new Map<number, Touch>();
  private startedAt = 0;
  private lastLandedAt = 0;
  private maxFingers = 0;

  private moving = false;
  private trail: Array<{ at: Point; time: number }> = [];

  get fingers(): number {
    return this.touches.size;
  }

  get isMoving(): boolean {
    return this.touches.size > 0 && this.moving;
  }

  has(id: number): boolean {
    return this.touches.has(id);
  }

  down(id: number, at: Point, time: number): void {
    if (this.touches.size === 0) {
      this.startedAt = time;
      this.maxFingers = 0;
      this.moving = false;
    }
    this.lastLandedAt = time;
    this.touches.set(id, { start: at, current: at });
    this.maxFingers = Math.max(this.maxFingers, this.touches.size);
    this.trail = [];
  }

  move(id: number, at: Point, time: number): GestureMove | null {
    const touch = this.touches.get(id);
    if (!touch) return null;
    const before = this.frame();
    touch.current = at;
    const after = this.frame();
    if (!this.moving) {
      this.moving = distance(touch.start, at) > TAP_SLOP_PX;
      return null;
    }
    this.trail.push({ at: after.center, time });
    return {
      pan: { x: after.center.x - before.center.x, y: after.center.y - before.center.y },
      center: after.center,
      scale: before.spread > 0 && after.spread > 0 ? after.spread / before.spread : 1,
    };
  }

  up(id: number, time: number): GestureEnd | null {
    const touch = this.touches.get(id);
    if (!this.touches.delete(id) || !touch) return null;
    if (this.touches.size > 0) {
      this.trail = [];
      return null;
    }
    if (this.moving) return { kind: 'release', velocity: this.releaseVelocity(time) };
    if (time - this.startedAt > TAP_MAX_MS) return null;
    if (this.lastLandedAt - this.startedAt > TAP_LANDING_MS) return null;
    return { kind: 'tap', fingers: this.maxFingers, at: touch.start };
  }

  cancel(): void {
    this.touches.clear();
  }

  private frame(): { center: Point; spread: number } {
    const points = [...this.touches.values()].map((touch) => touch.current);
    const center = {
      x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
      y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
    };
    const spread = points.reduce((sum, p) => sum + distance(p, center), 0) / points.length;
    return { center, spread };
  }

  private releaseVelocity(time: number): Point {
    const recent = this.trail.filter((entry) => time - entry.time <= VELOCITY_WINDOW_MS);
    const first = recent[0];
    const last = recent.at(-1);
    if (!first || !last || last.time === first.time) return { x: 0, y: 0 };
    const elapsed = time - first.time;
    return { x: (last.at.x - first.at.x) / elapsed, y: (last.at.y - first.at.y) / elapsed };
  }
}
