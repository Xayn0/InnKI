import type { CameraController } from '../engine/CameraController';
import type { Point } from '../model/types';
import type { SceneStore } from '../state/sceneStore';
import type { useToolStore } from '../state/toolStore';
import type { ViewStore } from '../state/viewStore';

export interface PointerSample {
  world: Point;

  screen: Point;

  pressure: number;

  time: number;
}

export interface ToolPointerEvent {
  pointerType: 'mouse' | 'pen' | 'touch';

  current: PointerSample;

  samples: PointerSample[];
}

export interface Tool {
  readonly cursor: string;
  onPointerDown(event: ToolPointerEvent): void;
  onPointerMove(event: ToolPointerEvent): void;
  onPointerUp(event: ToolPointerEvent): void;

  onPointerInterrupted?(): void;

  onPointerCancel(): void;
}

export interface ToolContext {
  store: SceneStore;
  view: ViewStore;
  camera: CameraController;
  settings: typeof useToolStore;
}

export const TAP_DISTANCE_PX = 6;
