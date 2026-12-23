/**
 * Strategy pattern: a tool turns pointer input into what is shown right now (the view's
 * `interaction`) and, when the gesture ends, into a command on the scene.
 *
 * The PointerRouter guarantees the order: one down, any number of moves, then one of up,
 * interrupted or cancel. A cancelled gesture must leave the scene untouched.
 */
import type { CameraController } from '../engine/CameraController';
import type { Point } from '../model/types';
import type { SceneStore } from '../state/sceneStore';
import type { useToolStore } from '../state/toolStore';
import type { ViewStore } from '../state/viewStore';

export interface PointerSample {
  world: Point;
  /** CSS pixels from the canvas's top-left corner. */
  screen: Point;
  /** 0..1 */
  pressure: number;
  /** Milliseconds, comparable between samples. */
  time: number;
}

export interface ToolPointerEvent {
  pointerType: 'mouse' | 'pen' | 'touch';
  /** Where the pointer is now; always the last entry of `samples`. */
  current: PointerSample;
  /** All positions since the previous event, oldest first. */
  samples: PointerSample[];
  /** Where the browser expects the pointer to go next. For display only. */
  predicted: PointerSample[];
}

export interface Tool {
  /** CSS cursor while the tool is active. */
  readonly cursor: string;
  onPointerDown(event: ToolPointerEvent): void;
  onPointerMove(event: ToolPointerEvent): void;
  onPointerUp(event: ToolPointerEvent): void;
  /**
   * The system took the pointer away in the middle of the gesture, which the user did not ask
   * for. Tools that have made something by then keep it; for all others this is a cancel.
   */
  onPointerInterrupted?(): void;
  /** The gesture turned out to mean something else, for example a pinch. */
  onPointerCancel(): void;
}

/** What tools work with. */
export interface ToolContext {
  store: SceneStore;
  view: ViewStore;
  camera: CameraController;
  settings: typeof useToolStore;
}

/** Movement below this many screen pixels counts as a tap. */
export const TAP_DISTANCE_PX = 6;
