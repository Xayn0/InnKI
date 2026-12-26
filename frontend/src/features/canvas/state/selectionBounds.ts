import { worldRectToScreen } from '../model/camera';
import { pickElements } from '../model/elements';
import { inflateRect, rectUnion, translateRect } from '../model/geometry';
import type { Rect } from '../model/types';
import type { SceneStore } from './sceneStore';
import type { ViewStore } from './viewStore';

const SELECTION_PADDING_PX = 10;

export function selectionScreenRect(store: SceneStore, view: ViewStore): Rect | null {
  const { scene, selection } = store.getState();
  const { camera, interaction } = view.getState();
  const bounds = rectUnion(pickElements(scene, selection));
  if (!bounds) return null;
  const shown = interaction.kind === 'moving' ? translateRect(bounds, interaction.offset) : bounds;
  return inflateRect(worldRectToScreen(camera, shown), SELECTION_PADDING_PX);
}
