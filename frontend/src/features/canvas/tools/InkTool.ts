import { AddElementsCommand } from '../commands/AddElementsCommand';
import { createStrokeElement, cutStroke, type StrokeStyle } from '../model/stroke';
import type { InkTool as InkToolName } from '../model/types';
import { IDLE } from '../state/viewStore';
import { noteWriting } from '../state/writing';
import { DOT_CURSOR } from './cursors';
import type { PointerSample, Tool, ToolContext, ToolPointerEvent } from './Tool';

/**
 * How far each pressure reading moves the current one. Sensors are noisy, which would show as a
 * line that changes its thickness all the time.
 */
const PRESSURE_RESPONSE = 0.3;

/**
 * Draws a stroke: the pen and the highlighter differ only in the style they start with.
 *
 * Only real samples are shown. Browsers can also predict where the pen will go next, but in fast
 * handwriting the prediction is wrong at every turn, and thin tails flicker around the tip.
 */
export class InkTool implements Tool {
  readonly cursor = DOT_CURSOR;
  private readonly name: InkToolName;
  private readonly context: ToolContext;
  private points: number[] = [];
  private pressure = 0;
  private style: StrokeStyle | null = null;

  constructor(name: InkToolName, context: ToolContext) {
    this.name = name;
    this.context = context;
  }

  onPointerDown(event: ToolPointerEvent): void {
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
  }

  onPointerMove(event: ToolPointerEvent): void {
    this.add(event.samples);
    this.show();
  }

  onPointerUp(): void {
    // The release event repeats the last position with zero pressure, so it is not recorded.
    if (this.style) {
      noteWriting();
      const { paperCorner, execute } = this.context.store.getState();
      const drawn = createStrokeElement(this.points, this.style);
      const stroke = paperCorner ? cutStroke(drawn, paperCorner) : drawn;
      if (stroke) execute(new AddElementsCommand([stroke], 'Draw stroke'));
    }
    this.onPointerCancel();
  }

  /** What has been written stays, however the stroke ended. */
  onPointerInterrupted(): void {
    this.onPointerUp();
  }

  onPointerCancel(): void {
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
    noteWriting();
    this.context.view.setState({
      interaction: { kind: 'drawing', points: this.points, style: this.style },
    });
  }
}
