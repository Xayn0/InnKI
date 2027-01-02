import { UpdateElementsCommand } from '../commands/commands';
import { distance, rectContainsPoint, rectUnion } from '../model/geometry';
import { moveElement, pickElements, wholeGroup } from '../model/elements';
import { elementAtPoint, elementsInLasso } from '../model/hitTest';
import { stopAtEdge } from '../model/paper';
import {
  canScaleElements,
  computeCornerScale,
  cornerPoint,
  oppositeCorner,
  scaleElementsAboutAnchor,
  type ResizeCorner,
} from '../model/scale';
import type { CanvasElement, ElementId, Point, Rect } from '../model/types';
import { resizeHandleAt, selectionScreenRect } from '../state/selectionBounds';
import { IDLE } from '../state/viewStore';
import { editText } from '../text/textEditing';
import {
  TAP_DISTANCE_PX,
  type PointerSample,
  type Tool,
  type ToolContext,
  type ToolPointerEvent,
} from './Tool';

const TAP_TOLERANCE_PX = 10;
const DOUBLE_TAP_MS = 350;
const HANDLE_HIT_RADIUS_PX = 16;
const HANDLE_HIT_RADIUS_TOUCH_PX = 22;

export class LassoTool implements Tool {
  readonly cursor = 'crosshair';
  private readonly context: ToolContext;
  private start: PointerSample | null = null;

  private grabbedSelection = false;
  private resizeCorner: ResizeCorner | null = null;
  private resizeOrigin: Rect | null = null;
  private resizeIds: ElementId[] = [];
  private resizeElements: CanvasElement[] = [];
  private path: Point[] = [];
  private lastTapAt = -Infinity;

  constructor(context: ToolContext) {
    this.context = context;
  }

  onPointerDown(event: ToolPointerEvent): void {
    this.start = event.current;
    this.path = [event.current.world];
    this.resizeCorner = null;
    this.resizeOrigin = null;
    this.resizeIds = [];
    this.resizeElements = [];
    this.grabbedSelection = false;

    const box = selectionScreenRect(this.context.store, this.context.view);
    const { scene, selection } = this.context.store.getState();
    const selected = pickElements(scene, selection);
    const hitRadius =
      event.pointerType === 'touch' ? HANDLE_HIT_RADIUS_TOUCH_PX : HANDLE_HIT_RADIUS_PX;
    const corner =
      box && canScaleElements(selected)
        ? resizeHandleAt(event.current.screen, box, hitRadius)
        : null;
    if (corner) {
      const origin = rectUnion(selected);
      if (origin) {
        this.resizeCorner = corner;
        this.resizeOrigin = origin;
        this.resizeIds = [...selection];
        this.resizeElements = [...selected];
        return;
      }
    }
    this.grabbedSelection = box !== null && rectContainsPoint(box, event.current.screen);
  }

  onPointerMove(event: ToolPointerEvent): void {
    if (!this.start) return;
    const { interaction } = this.context.view.getState();

    if (interaction.kind === 'idle' && this.isTap(event.current)) return;

    if (this.resizeCorner && this.resizeOrigin) {
      if (!this.hasUnchangedResizeTarget()) {
        this.onPointerCancel();
        return;
      }
      const { paperCorner } = this.context.store.getState();
      const anchor = oppositeCorner(this.resizeOrigin, this.resizeCorner);
      const handleStart = cornerPoint(this.resizeOrigin, this.resizeCorner);
      const targetCorner = {
        x: handleStart.x + (event.current.world.x - this.start.world.x),
        y: handleStart.y + (event.current.world.y - this.start.world.y),
      };
      const scale = computeCornerScale(
        this.resizeOrigin,
        this.resizeCorner,
        targetCorner,
        paperCorner,
      );
      this.context.view.setState({
        interaction: {
          kind: 'resizing',
          corner: this.resizeCorner,
          origin: this.resizeOrigin,
          anchor,
          scale,
        },
      });
      return;
    }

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
    if (!this.start) return;
    const { interaction } = this.context.view.getState();
    const { scene, selection, execute, setSelection } = this.context.store.getState();
    switch (interaction.kind) {
      case 'resizing': {
        if (!this.hasUnchangedResizeTarget()) break;
        if (Math.abs(interaction.scale - 1) < 1e-3) break;
        const scaled = scaleElementsAboutAnchor(
          this.resizeElements,
          interaction.origin,
          interaction.anchor,
          interaction.scale,
        );
        execute(UpdateElementsCommand.fromScene(scene, scaled, 'Resize'));
        break;
      }
      case 'moving': {
        const { offset } = interaction;

        if (offset.x === 0 && offset.y === 0) break;
        const moved = pickElements(scene, selection).map((element) => moveElement(element, offset));
        execute(UpdateElementsCommand.fromScene(scene, moved, 'Move'));
        break;
      }
      case 'lassoing':
        setSelection(elementsInLasso(scene, this.path));
        break;
      default:
        if (!this.resizeCorner) this.tap(event.current);
    }
    this.onPointerCancel();
  }

  onPointerCancel(): void {
    this.start = null;
    this.path = [];
    this.resizeCorner = null;
    this.resizeOrigin = null;
    this.resizeIds = [];
    this.resizeElements = [];
    this.grabbedSelection = false;
    this.context.view.setState({ interaction: IDLE });
  }

  private hasUnchangedResizeTarget(): boolean {
    const { scene, selection } = this.context.store.getState();
    if (selection.length !== this.resizeIds.length) return false;
    for (let i = 0; i < this.resizeIds.length; i += 1) {
      const id = this.resizeIds[i]!;
      if (selection[i] !== id) return false;
      if (scene.elements[id] !== this.resizeElements[i]) return false;
    }
    return true;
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
}
