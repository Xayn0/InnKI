import { createContext, use } from 'react';
import type { CameraController } from '../engine/CameraController';
import type { SceneStore } from '../state/sceneStore';
import type { ViewStore } from '../state/viewStore';

export interface CanvasContextValue {
  store: SceneStore;
  view: ViewStore;
  camera: CameraController;
}

export const CanvasContext = createContext<CanvasContextValue | null>(null);

export function useCanvas(): CanvasContextValue {
  const context = use(CanvasContext);
  if (!context) throw new Error('useCanvas must be used inside a CanvasView');
  return context;
}
