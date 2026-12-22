import { worldRectToScreen } from '../model/camera';
import { pickElements } from '../model/elements';
import { inflateRect, rectUnion, translateRect } from '../model/geometry';
import type { Rect } from '../model/types';
import type { SceneStore } from './sceneStore';
import type { ViewStore } from './viewStore';

/** Space between the selected elements and the box around them, in screen pixels. */
export const SELECTION_PADDING_PX = 10;

/** The selection box on screen, following a drag in progress. Null without a selection. */
export function selectionScreenRect(store: SceneStore, view: ViewStore): Rect | null {
  const { scene, selection } = store.getState();
  const { camera, interaction } = view.getState();
  const bounds = rectUnion(pickElements(scene, selection));
  if (!bounds) return null;
  const shown = interaction.kind === 'moving' ? translateRect(bounds, interaction.offset) : bounds;
  return inflateRect(worldRectToScreen(camera, shown), SELECTION_PADDING_PX);
}
