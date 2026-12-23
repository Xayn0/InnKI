import { useEffect, useRef, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { shallow } from 'zustand/shallow';
import type { PreviewItem } from '../api';
import { useCanvas } from '../hooks/canvasContext';
import { useFollowView } from '../hooks/useFollowView';
import { placePreviewActions } from '../layout/chromePlacement';
import { markBounds, noteBounds } from '../model/annotation';
import { visibleWorldRect, worldRectToScreen } from '../model/camera';
import { occupiedAreas, pickElements, sceneElements } from '../model/elements';
import { rectsIntersect, rectUnion } from '../model/geometry';
import type { Rect, SceneData } from '../model/types';
import type { ViewState } from '../state/viewStore';

interface PreviewActionsProps {
  render: (proposalId: string) => ReactNode;
}

/** Finding a free spot looks at everything on screen, which waits until the pen rests. */
const REST_MS = 300;

/**
 * The accept/reject controls of every pending AI proposal, next to its content and at constant size
 * on screen. They are placed one after the other, so that they do not cover each other either.
 */
export function PreviewActions({ render }: PreviewActionsProps) {
  const { store, view } = useCanvas();
  const preview = useStore(store, (state) => state.preview);
  const listRef = useRef<HTMLDivElement>(null);
  /** What the controls have been placed for. */
  const placed = useRef<Partial<Pick<ViewState, 'camera' | 'viewport'> & { preview: unknown }>>({});
  const restTimer = useRef(0);

  const place = () => {
    const { camera, viewport } = view.getState();
    const { scene } = store.getState();
    placed.current = { camera, viewport, preview };
    const visible = visibleWorldRect(camera, viewport);
    const toScreen = (area: Rect) => worldRectToScreen(camera, area);
    const covered = [...sceneElements(scene), ...preview.flatMap((item) => item.elements)]
      // There is always a page under what is written on it.
      .filter((element) => element.type !== 'pdf-page')
      .flatMap(occupiedAreas)
      .filter((area) => rectsIntersect(area, visible))
      .map(toScreen);

    preview.forEach((item, index) => {
      const node = listRef.current?.children[index];
      if (!(node instanceof HTMLElement)) return;
      const actions = { width: node.offsetWidth, height: node.offsetHeight };
      const { target, note } = findSubject(item, scene);
      const position =
        target &&
        placePreviewActions({
          target: toScreen(target),
          note: note && toScreen(note),
          actions,
          viewport,
          obstacles: covered,
        });
      node.style.visibility = position ? 'visible' : 'hidden';
      if (!position) return;
      node.style.transform = `translate(${position.x}px, ${position.y}px)`;
      covered.push({ ...position, ...actions });
    });
  };

  const placeAtRest = () => {
    clearTimeout(restTimer.current);
    restTimer.current = window.setTimeout(() => {
      if (view.getState().interaction.kind === 'idle') place();
      else placeAtRest();
    }, REST_MS);
  };

  useFollowView(() => {
    if (preview.length === 0) return;
    const { camera, viewport } = view.getState();
    const isWhereItWas = shallow(placed.current, { camera, viewport, preview });
    // Then only the scene is another one, as after every stroke.
    if (isWhereItWas) placeAtRest();
    else place();
  });
  useEffect(() => () => clearTimeout(restTimer.current), []);

  return (
    <div ref={listRef}>
      {preview.map(({ proposalId }) => (
        <div key={proposalId} className="invisible absolute top-0 left-0 w-max">
          {render(proposalId)}
        </div>
      ))}
    </div>
  );
}

/** What the controls belong to. A proposal that only erases belongs to what it erases. */
function findSubject(
  { elements, replacesIds, area }: PreviewItem,
  scene: SceneData,
): { target: Rect | null; note?: Rect } {
  if (area) return { target: area };
  const [first] = elements;
  if (first?.type === 'annotation') {
    return { target: markBounds(first), note: noteBounds(first) ?? undefined };
  }
  return { target: rectUnion(first ? elements : pickElements(scene, replacesIds)) };
}
