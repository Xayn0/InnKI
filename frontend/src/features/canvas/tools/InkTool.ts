import { AddElementsCommand } from '../commands/AddElementsCommand';
import { RemoveElementsCommand } from '../commands/RemoveElementsCommand';
import { UpdateElementsCommand } from '../commands/UpdateElementsCommand';
import { createStrokeElement, cutStroke, type StrokeStyle } from '../model/stroke';
import type { InkTool as InkToolName, Point } from '../model/types';
import { adjustShape } from '../shapes/adjustShape';
import { recognizeShape } from '../shapes/recognizeShape';
import { shapeToPoints } from '../shapes/renderShape';
import type { SnappedShape } from '../shapes/types';
import { IDLE } from '../state/viewStore';
import { noteWriting } from '../state/writing';
import { DOT_CURSOR } from './cursors';
import type { PointerSample, Tool, ToolContext, ToolPointerEvent } from './Tool';

/**
 * How far each pressure reading moves the current one. Sensors are noisy, which would show as a
 * line that changes its thickness all the time.
 */
const PRESSURE_RESPONSE = 0.3;

/** How long the tip must rest before a rough stroke snaps to a clean shape. */
const HOLD_DELAY_MS = 600;
/** Movement within this many screen pixels still counts as holding still, at any zoom. */
const HOLD_SLOP_PX = 6;
const HOLD_SLOP_SQ = HOLD_SLOP_PX * HOLD_SLOP_PX;

/**
 * Draws a stroke: the pen and the highlighter differ only in the style they start with.
 *
 * Only real samples are shown. Browsers can also predict where the pen will go next, but in fast
 * handwriting the prediction is wrong at every turn, and thin tails flicker around the tip.
 *
 * When "Hold for clean shapes" is on, keeping the tip still at the end of a rough line, arrow,
 * rectangle, triangle or ellipse turns it into a clean stroke. While the pen is moving, only a
 * squared-distance check runs so writing feel and stored samples stay unchanged.
 */
export class InkTool implements Tool {
  readonly cursor = DOT_CURSOR;
  private readonly name: InkToolName;
  private readonly context: ToolContext;
  private points: number[] = [];
  private pressure = 0;
  private style: StrokeStyle | null = null;
  private holdAnchor: Point = { x: 0, y: 0 };
  private holdSince = 0;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private snapped: SnappedShape | null = null;
  private shapePoints: number[] | null = null;
  private shapeStyle: StrokeStyle | null = null;
  private draggingShape = false;

  constructor(name: InkToolName, context: ToolContext) {
    this.name = name;
    this.context = context;
  }

  onPointerDown(event: ToolPointerEvent): void {
    this.clearHold();
    this.context.store.getState().setSelection([]);
    this.points = [];
    this.pressure = event.samples[0]?.pressure ?? 0;
    this.add(event.samples);
    this.style = {
      ...this.context.settings.getState().styles[this.name],
      tool: this.name,
      // Mice and fingers report no real pressure; speed stands in for it.
      simulatePressure: event.pointerType !== 'pen',
    };
    this.show();
    if (this.context.settings.getState().holdForShapes) {
      this.holdAnchor = event.current.screen;
      this.holdSince = Date.now();
      this.scheduleHold(HOLD_DELAY_MS);
    }
  }

  onPointerMove(event: ToolPointerEvent): void {
    if (this.snapped) {
      this.updateSnapped(event.current);
      return;
    }
    this.add(event.samples);
    this.show();
    if (this.context.settings.getState().holdForShapes) {
      this.trackHold(event.current.screen);
    }
  }

  onPointerUp(): void {
    // The release event repeats the last position with zero pressure, so it is not recorded.
    if (this.style) {
      noteWriting();
      this.commit();
    }
    this.onPointerCancel();
  }

  /** What has been written stays, however the stroke ended. */
  onPointerInterrupted(): void {
    this.onPointerUp();
  }

  onPointerCancel(): void {
    this.clearHold();
    this.points = [];
    this.style = null;
    this.context.view.setState({ interaction: IDLE });
  }

  private add(samples: readonly PointerSample[]): void {
    const added = samples.flatMap(({ world, pressure }) => {
      this.pressure += (pressure - this.pressure) * PRESSURE_RESPONSE;
      return [world.x, world.y, this.pressure];
    });
    this.points = this.points.concat(added);
  }

  private show(): void {
    if (!this.style) return;
    this.showPoints(this.points, this.style);
  }

  private showPoints(points: number[], style: StrokeStyle): void {
    noteWriting();
    this.context.view.setState({
      interaction: { kind: 'drawing', points, style },
    });
  }

  private trackHold(screen: Point): void {
    const dx = screen.x - this.holdAnchor.x;
    const dy = screen.y - this.holdAnchor.y;
    if (dx * dx + dy * dy <= HOLD_SLOP_SQ) return;
    this.holdAnchor = screen;
    this.holdSince = Date.now();
    // Avoid clearing and recreating a timer on every move; only arm one if an earlier check ended.
    if (this.holdTimer === null) this.scheduleHold(HOLD_DELAY_MS);
  }

  private scheduleHold(delay: number): void {
    this.holdTimer = setTimeout(() => {
      this.holdTimer = null;
      if (!this.style || this.snapped) return;
      const remaining = HOLD_DELAY_MS - (Date.now() - this.holdSince);
      if (remaining > 5) {
        this.scheduleHold(remaining);
        return;
      }
      this.trySnap();
    }, delay);
  }

  private trySnap(): void {
    if (!this.style || this.points.length < 6) return;
    const { zoom } = this.context.view.getState().camera;
    const shape = recognizeShape(this.points, zoom);
    if (!shape) return;
    const holdPoint: Point = { x: this.points.at(-3)!, y: this.points.at(-2)! };
    this.snapped = { initial: shape, holdPoint };
    this.draggingShape = false;
    this.shapeStyle = { ...this.style, simulatePressure: false };
    this.shapePoints = shapeToPoints(shape, this.style.size);
    this.showPoints(this.shapePoints, this.shapeStyle);
  }

  private updateSnapped(sample: PointerSample): void {
    if (!this.snapped || !this.shapeStyle) return;
    if (!this.draggingShape) {
      const dx = sample.screen.x - this.holdAnchor.x;
      const dy = sample.screen.y - this.holdAnchor.y;
      if (dx * dx + dy * dy <= HOLD_SLOP_SQ) return;
      this.draggingShape = true;
    }
    const adjusted = adjustShape(this.snapped, sample.world);
    this.shapePoints = shapeToPoints(adjusted, this.shapeStyle.size);
    this.showPoints(this.shapePoints, this.shapeStyle);
  }

  private commit(): void {
    if (!this.style) return;
    const { paperCorner, execute } = this.context.store.getState();
    const drawn = createStrokeElement(this.points, this.style);
    const rough = paperCorner ? cutStroke(drawn, paperCorner) : drawn;
    if (!this.snapped || !this.shapePoints || !this.shapeStyle) {
      if (rough) execute(new AddElementsCommand([rough], 'Draw stroke'));
      return;
    }
    const cleanRaw = createStrokeElement(this.shapePoints, this.shapeStyle);
    const clean = paperCorner ? cutStroke(cleanRaw, paperCorner) : cleanRaw;
    if (rough && clean) {
      // Two undo steps: first undo returns to the rough drawing, second removes it completely.
      execute(new AddElementsCommand([rough], 'Draw stroke'));
      execute(
        UpdateElementsCommand.fromScene(
          this.context.store.getState().scene,
          [{ ...clean, id: rough.id }],
          'Clean up shape',
        ),
      );
    } else if (clean) {
      execute(new AddElementsCommand([clean], 'Draw shape'));
    } else if (rough) {
      execute(new AddElementsCommand([rough], 'Draw stroke'));
      execute(
        RemoveElementsCommand.fromScene(
          this.context.store.getState().scene,
          [rough.id],
          'Clean up shape',
        ),
      );
    }
  }

  private clearHold(): void {
    if (this.holdTimer !== null) {
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
    }
    this.snapped = null;
    this.shapePoints = null;
    this.shapeStyle = null;
    this.draggingShape = false;
  }
}
