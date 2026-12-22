import type { Point } from '../model/types';
import type { Tool, ToolContext, ToolPointerEvent } from './Tool';

/** Drags the paper around. Also used for the middle mouse button and for space + drag. */
export class HandTool implements Tool {
  readonly cursor = 'grab';
  private readonly context: ToolContext;
  private last: Point = { x: 0, y: 0 };

  constructor(context: ToolContext) {
    this.context = context;
  }

  onPointerDown(event: ToolPointerEvent): void {
    this.last = event.current.screen;
  }

  onPointerMove(event: ToolPointerEvent): void {
    const { screen } = event.current;
    this.context.camera.panBy({ x: screen.x - this.last.x, y: screen.y - this.last.y });
    this.last = screen;
  }

  onPointerUp(): void {}

  onPointerCancel(): void {}
}
