import { AddElementsCommand } from '../commands/AddElementsCommand';
import { createStrokeElement, type StrokeStyle } from '../model/stroke';
import type { InkTool as InkToolName } from '../model/types';
import { IDLE } from '../state/viewStore';
import type { PointerSample, Tool, ToolContext, ToolPointerEvent } from './Tool';

/** Draws a stroke: the pen and the highlighter differ only in the style they start with. */
export class InkTool implements Tool {
  readonly cursor = 'crosshair';
  private readonly name: InkToolName;
  private readonly context: ToolContext;
  private points: number[] = [];
  private style: StrokeStyle | null = null;

  constructor(name: InkToolName, context: ToolContext) {
    this.name = name;
    this.context = context;
  }

  onPointerDown(event: ToolPointerEvent): void {
    this.context.store.getState().setSelection([]);
    this.points = flatten(event.samples);
    this.style = {
      ...this.context.settings.getState().styles[this.name],
      tool: this.name,
      // Mice and fingers report no real pressure; speed stands in for it.
      simulatePressure: event.pointerType !== 'pen',
    };
    this.show([]);
  }

  onPointerMove(event: ToolPointerEvent): void {
    this.points = this.points.concat(flatten(event.samples));
    this.show(flatten(event.predicted));
  }

  onPointerUp(): void {
    // The release event repeats the last position with zero pressure, so it is not recorded.
    if (this.style) {
      const stroke = createStrokeElement(this.points, this.style);
      this.context.store.getState().execute(new AddElementsCommand([stroke], 'Draw stroke'));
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

  private show(predicted: number[]): void {
    if (!this.style) return;
    this.context.view.setState({
      interaction: { kind: 'drawing', points: this.points, predicted, style: this.style },
    });
  }
}

function flatten(samples: readonly PointerSample[]): number[] {
  return samples.flatMap(({ world, pressure }) => [world.x, world.y, pressure]);
}
