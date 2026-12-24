/** Text that comes from the keyboard or the clipboard, and so has no tapped point to go to. */
import { AddElementsCommand } from '../commands/AddElementsCommand';
import type { CameraController } from '../engine/CameraController';
import { findPlacement } from '../layout/findPlacement';
import { readableWorldRect } from '../model/camera';
import { occupiedAreas, pickElements, sceneElements } from '../model/elements';
import { rectCenter } from '../model/geometry';
import { clipToPaper } from '../model/paper';
import type { Rect, Size } from '../model/types';
import type { SceneStore } from '../state/sceneStore';
import { useToolStore } from '../state/toolStore';
import type { ViewStore } from '../state/viewStore';
import { editText, emptyText, startText } from './textEditing';
import { measureText, TEXT_LINE_HEIGHT } from './textMarkup';

interface Canvas {
  store: SceneStore;
  view: ViewStore;
  camera: CameraController;
}

/** Room for a few words. The text can grow beyond it. */
const FIRST_WORDS_WIDTH = 240;
/** Lines typed one after the other read as one text. */
const LINE_GAP = 8;

/** Opens the selected text, or with the text tool a new one on free paper in the middle of the view. */
export function writeWithKeyboard({ store, view, camera }: Canvas): void {
  const { scene, selection, setSelection } = store.getState();
  const [selected, ...others] = pickElements(scene, selection);
  if (selected?.type === 'text' && others.length === 0) {
    setSelection([]);
    editText(view, selected);
    return;
  }

  const { tool, styles } = useToolStore.getState();
  if (tool !== 'text') return;
  const height = styles.text.size * TEXT_LINE_HEIGHT;
  const spot = freeSpot(store, view, { width: FIRST_WORDS_WIDTH, height });
  setSelection([]);
  startText(store, view, { x: spot.x, y: spot.y + height / 2 }, styles.text);
  camera.reveal(spot);
}

/** Adds the text in the middle of the view and selects it, so that it can be moved from there. */
export function pasteText({ store, view, camera }: Canvas, text: string): void {
  const { styles, setTool } = useToolStore.getState();
  const size = measureText(text, styles.text.size);
  const area = readableArea(store, view);
  const middle = rectCenter(area);
  // A long text starts where reading starts.
  const x = Math.max(area.x, middle.x - size.width / 2);
  const y = Math.max(area.y, middle.y - size.height / 2);
  const element = { ...emptyText({ x, y }, styles.text), text, ...size };

  setTool('lasso');
  store.getState().execute(new AddElementsCommand([element], 'Paste text'));
  store.getState().setSelection([element.id]);
  camera.reveal({ x, y, width: size.width, height: Math.min(size.height, area.height) });
}

function readableArea(store: SceneStore, view: ViewStore): Rect {
  const { camera, viewport } = view.getState();
  return clipToPaper(readableWorldRect(camera, viewport), store.getState().paperCorner);
}

function freeSpot(store: SceneStore, view: ViewStore, size: Size): Rect {
  const { scene, paperCorner } = store.getState();
  const area = readableArea(store, view);
  const { x, y } = findPlacement({
    anchor: { ...rectCenter(area), width: 0, height: 0 },
    size,
    // Pages of a PDF are there to be written on.
    obstacles: sceneElements(scene)
      .filter(({ locked }) => !locked)
      .flatMap(occupiedAreas),
    preferred: 'below',
    gap: LINE_GAP,
    viewport: area,
    corner: paperCorner ?? undefined,
  });
  return { x, y, ...size };
}
