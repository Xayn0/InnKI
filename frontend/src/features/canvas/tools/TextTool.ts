import { distance } from '../model/geometry';
import { elementAtPoint } from '../model/hitTest';
import { isOnPaper } from '../model/paper';
import type { Point } from '../model/types';
import { editText, startText } from '../text/textEditing';
import { TAP_DISTANCE_PX, type Tool, type ToolContext, type ToolPointerEvent } from './Tool';

/** Tap on empty paper to type there, tap an existing text to edit it. */
export class TextTool implements Tool {
  readonly cursor = 'text';
  private readonly context: ToolContext;
  private start: Point = { x: 0, y: 0 };
  /** This press only closes the text being edited; it does not open another one. */
  private closesEditor = false;

  constructor(context: ToolContext) {
    this.context = context;
  }

  onPointerDown(event: ToolPointerEvent): void {
    this.context.store.getState().setSelection([]);
    this.start = event.current.screen;
    this.closesEditor = this.context.view.getState().editing !== null;
  }

  onPointerMove(): void {}

  onPointerUp({ current }: ToolPointerEvent): void {
    if (this.closesEditor || distance(this.start, current.screen) > TAP_DISTANCE_PX) return;
    const { store, view, settings } = this.context;
    const { scene, paperCorner } = store.getState();
    const existing = elementAtPoint(scene, current.world, 0);
    if (existing?.type === 'text') editText(view, existing);
    else if (isOnPaper(current.world, paperCorner)) {
      startText(store, view, current.world, settings.getState().styles.text);
    }
  }

  onPointerCancel(): void {}
}
