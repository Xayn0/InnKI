import {
  AddElementsCommand,
  RemoveElementsCommand,
  UpdateElementsCommand,
} from '../commands/commands';
import { createStrokeElement, cutStroke, type StrokeStyle } from '../model/stroke';
import type { InkTool as InkToolName, StrokeElement } from '../model/types';
import { ShapeHold } from '../shapes/ShapeHold';
import { IDLE } from '../state/viewStore';
import { noteWriting } from '../state/writing';
import { DOT_CURSOR } from './cursors';
import type { PointerSample, Tool, ToolContext, ToolPointerEvent } from './Tool';

const PRESSURE_RESPONSE = 0.3;

export class InkTool implements Tool {
  readonly cursor = DOT_CURSOR;
  private readonly name: InkToolName;
  private readonly context: ToolContext;
  private readonly hold: ShapeHold;
  private points: number[] = [];
  private pressure = 0;
  private style: StrokeStyle | null = null;

  constructor(name: InkToolName, context: ToolContext) {
    this.name = name;
    this.context = context;
    this.hold = new ShapeHold(
      () =>
        this.style && {
          points: this.points,
          style: this.style,
          zoom: this.context.view.getState().camera.zoom,
        },
      ({ points, style }) => this.show(points, style),
    );
  }

  onPointerDown(event: ToolPointerEvent): void {
    this.context.store.getState().setSelection([]);
    this.points = [];
    this.pressure = event.samples[0]?.pressure ?? 0;
    this.add(event.samples);
    this.style = {
      ...this.context.settings.getState().styles[this.name],
      tool: this.name,

      simulatePressure: event.pointerType !== 'pen',
    };
    this.show();
    if (this.context.settings.getState().holdForShapes) this.hold.start(event.current.screen);
    else this.hold.cancel();
  }

  onPointerMove(event: ToolPointerEvent): void {
    if (this.hold.move(event.current)) return;
    this.add(event.samples);
    this.show();
  }

  onPointerUp(): void {
    if (this.style) {
      noteWriting();
      this.commit();
    }
    this.onPointerCancel();
  }

  onPointerInterrupted(): void {
    this.onPointerUp();
  }

  onPointerCancel(): void {
    this.hold.cancel();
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

  private show(points = this.points, style = this.style): void {
    if (!style) return;
    noteWriting();
    this.context.view.setState({ interaction: { kind: 'drawing', points, style } });
  }

  private commit(): void {
    if (!this.style) return;
    const { execute } = this.context.store.getState();
    const rough = this.buildStroke(this.points, this.style);
    if (rough) execute(new AddElementsCommand([rough], 'Draw stroke'));
    if (!this.hold.stroke) return;
    const clean = this.buildStroke(this.hold.stroke.points, this.hold.stroke.style);
    const { scene } = this.context.store.getState();

    if (rough && clean) {
      execute(
        UpdateElementsCommand.fromScene(scene, [{ ...clean, id: rough.id }], 'Clean up shape'),
      );
    } else if (clean) {
      execute(new AddElementsCommand([clean], 'Draw shape'));
    } else if (rough) {
      execute(RemoveElementsCommand.fromScene(scene, [rough.id], 'Clean up shape'));
    }
  }

  private buildStroke(points: readonly number[], style: StrokeStyle): StrokeElement | null {
    const { paperCorner } = this.context.store.getState();
    const stroke = createStrokeElement(points, style);
    return paperCorner ? cutStroke(stroke, paperCorner) : stroke;
  }
}
