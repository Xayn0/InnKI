import { UpdateElementsCommand } from '../commands/UpdateElementsCommand';
import { distance, rectContainsPoint } from '../model/geometry';
import { moveElement, pickElements, wholeGroup } from '../model/elements';
import { elementAtPoint, elementsInLasso } from '../model/hitTest';
import { stopAtEdge } from '../model/paper';
import type { Point } from '../model/types';
import { selectionScreenRect } from '../state/selectionBounds';
import { IDLE } from '../state/viewStore';
import { editText } from '../text/textEditing';
import {
  TAP_DISTANCE_PX,
  type PointerSample,
  type Tool,
  type ToolContext,
  type ToolPointerEvent,
} from './Tool';

/** Thin ink is hard to hit exactly with a finger or pen. */
const TAP_TOLERANCE_PX = 10;
const DOUBLE_TAP_MS = 350;

/**
 * Selects by drawing a loop around things or by tapping one of them, which selects a result of the
 * AI as a whole. Dragging the selection moves it as one undo step; double-tapping a text edits it.
 */
export class LassoTool implements Tool {
  readonly cursor = 'crosshair';
  private readonly context: ToolContext;
  private start: PointerSample | null = null;
  /** The pointer went down on the selection, so dragging moves it instead of drawing a loop. */
  private grabbedSelection = false;
  private path: Point[] = [];
  private lastTapAt = -Infinity;

  constructor(context: ToolContext) {
    this.context = context;
  }

  onPointerDown(event: ToolPointerEvent): void {
    this.start = event.current;
    this.path = [event.current.world];
    this.grabbedSelection = this.isOnSelection(event.current);
  }

  onPointerMove(event: ToolPointerEvent): void {
    if (!this.start) return;
    const { interaction } = this.context.view.getState();
    // Until the pointer has clearly moved this may still be a tap.
    if (interaction.kind === 'idle' && this.isTap(event.current)) return;

    if (this.grabbedSelection) {
      const { world } = event.current;
      const { scene, selection, paperCorner } = this.context.store.getState();
      const dragged = { x: world.x - this.start.world.x, y: world.y - this.start.world.y };
      const offset = stopAtEdge(pickElements(scene, selection), dragged, paperCorner);
      this.context.view.setState({ interaction: { kind: 'moving', offset } });
    } else {
      this.path = [...this.path, ...event.samples.map((sample) => sample.world)];
      this.context.view.setState({ interaction: { kind: 'lassoing', path: this.path } });
    }
  }

  onPointerUp(event: ToolPointerEvent): void {
    const { interaction } = this.context.view.getState();
    const { scene, selection, execute, setSelection } = this.context.store.getState();
    switch (interaction.kind) {
      case 'moving': {
        const { offset } = interaction;
        // Pushed against the edge of the paper, it has not moved.
        if (offset.x === 0 && offset.y === 0) break;
        const moved = pickElements(scene, selection).map((element) => moveElement(element, offset));
        execute(UpdateElementsCommand.fromScene(scene, moved, 'Move'));
        break;
      }
      case 'lassoing':
        setSelection(elementsInLasso(scene, this.path));
        break;
      default:
        this.tap(event.current);
    }
    this.onPointerCancel();
  }

  onPointerCancel(): void {
    this.start = null;
    this.path = [];
    this.context.view.setState({ interaction: IDLE });
  }

  private tap({ world, time }: PointerSample): void {
    const { scene, setSelection } = this.context.store.getState();
    const tolerance = TAP_TOLERANCE_PX / this.context.view.getState().camera.zoom;
    const element = elementAtPoint(scene, world, tolerance);
    const isDoubleTap = time - this.lastTapAt < DOUBLE_TAP_MS;
    this.lastTapAt = time;
    if (isDoubleTap && element?.type === 'text') {
      setSelection([]);
      editText(this.context.view, element);
    } else {
      setSelection(element ? wholeGroup(scene, element) : []);
    }
  }

  private isTap(sample: PointerSample): boolean {
    return this.start !== null && distance(this.start.screen, sample.screen) < TAP_DISTANCE_PX;
  }

  private isOnSelection(sample: PointerSample): boolean {
    const box = selectionScreenRect(this.context.store, this.context.view);
    return box !== null && rectContainsPoint(box, sample.screen);
  }
}
