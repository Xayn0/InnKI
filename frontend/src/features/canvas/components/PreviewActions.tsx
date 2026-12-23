import { useRef, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { PreviewItem } from '../api';
import { useCanvas } from '../hooks/canvasContext';
import { useFollowView } from '../hooks/useFollowView';
import { placePreviewActions } from '../layout/chromePlacement';
import { markBounds, noteBounds } from '../model/annotation';
import { visibleWorldRect, worldRectToScreen } from '../model/camera';
import { occupiedAreas, pickElements, sceneElements } from '../model/elements';
import { rectsIntersect, rectUnion } from '../model/geometry';
import type { Rect, SceneData } from '../model/types';

interface PreviewActionsProps {
  render: (proposalId: string) => ReactNode;
}

/**
 * The accept/reject controls of every pending AI proposal, next to its content and at constant size
 * on screen. They are placed one after the other, so that they do not cover each other either.
 */
export function PreviewActions({ render }: PreviewActionsProps) {
  const { store, view } = useCanvas();
  const preview = useStore(store, (state) => state.preview);
  const listRef = useRef<HTMLDivElement>(null);

  useFollowView(() => {
    const { camera, viewport, interaction } = view.getState();
    // Nothing moves while the pen is down, and this would run for each of its movements.
    if (preview.length === 0 || interaction.kind === 'drawing') return;

    const { scene } = store.getState();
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
  });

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
