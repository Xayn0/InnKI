import { RemoveElementsCommand } from '../commands/commands';
import { marksAlongPath } from '../model/hitTest';
import type { ElementId, Point } from '../model/types';
import { IDLE } from '../state/viewStore';
import { ringCursor } from './cursors';
import type { Tool, ToolContext, ToolPointerEvent } from './Tool';

const ERASER_RADIUS_PX = 9;

export class EraserTool implements Tool {
  readonly cursor = ringCursor(ERASER_RADIUS_PX);
  private readonly context: ToolContext;
  private touched = new Set<ElementId>();
  private last: Point = { x: 0, y: 0 };

  constructor(context: ToolContext) {
    this.context = context;
  }

  onPointerDown(event: ToolPointerEvent): void {
    this.context.store.getState().setSelection([]);
    this.touched = new Set();
    this.last = event.current.world;
    this.onPointerMove(event);
  }

  onPointerMove(event: ToolPointerEvent): void {
    const { scene } = this.context.store.getState();
    const { camera } = this.context.view.getState();
    const radius = ERASER_RADIUS_PX / camera.zoom;
    const touched = new Set(this.touched);
    for (const { world } of event.samples) {
      for (const id of marksAlongPath(scene, this.last, world, radius)) touched.add(id);
      this.last = world;
    }
    this.touched = touched;
    this.context.view.setState({
      interaction: { kind: 'erasing', ids: touched, at: event.current.world, radius },
    });
  }

  onPointerUp(): void {
    const { scene, execute } = this.context.store.getState();
    if (this.touched.size > 0) {
      execute(RemoveElementsCommand.fromScene(scene, [...this.touched], 'Erase'));
    }
    this.onPointerCancel();
  }

  onPointerInterrupted(): void {
    this.onPointerUp();
  }

  onPointerCancel(): void {
    this.touched = new Set();
    this.context.view.setState({ interaction: IDLE });
  }
}
