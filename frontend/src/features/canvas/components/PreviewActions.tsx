import { useCallback, useMemo, useRef, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { shallow } from 'zustand/shallow';
import { mergeRefs } from '@/shared/lib/mergeRefs';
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

const REST_MS = 300;

export function PreviewActions({ render }: PreviewActionsProps) {
  const { store, view } = useCanvas();
  const preview = useStore(store, (state) => state.preview);
  const listRef = useRef<HTMLDivElement>(null);

  const placed = useRef<Partial<Pick<ViewState, 'camera' | 'viewport'> & { preview: unknown }>>({});
  const restTimer = useRef(0);

  const place = useCallback(() => {
    const { camera, viewport } = view.getState();
    const { scene, preview: currentPreview } = store.getState();
    placed.current = { camera, viewport, preview: currentPreview };
    const visible = visibleWorldRect(camera, viewport);
    const toScreen = (area: Rect) => worldRectToScreen(camera, area);
    const covered = [...sceneElements(scene), ...currentPreview.flatMap((item) => item.elements)]

      .filter((element) => element.type !== 'pdf-page')
      .flatMap(occupiedAreas)
      .filter((area) => rectsIntersect(area, visible))
      .map(toScreen);

    currentPreview.forEach((item, index) => {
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
  }, [store, view]);

  const placeAtRest = useCallback(() => {
    const schedule = () => {
      clearTimeout(restTimer.current);
      restTimer.current = window.setTimeout(() => {
        if (view.getState().interaction.kind === 'idle') place();
        else schedule();
      }, REST_MS);
    };
    schedule();
  }, [view, place]);

  const follow = useCallback(() => {
    const currentPreview = store.getState().preview;
    if (currentPreview.length === 0) return;
    const { camera, viewport } = view.getState();
    const isWhereItWas = shallow(placed.current, { camera, viewport, preview: currentPreview });

    if (isWhereItWas) placeAtRest();
    else place();
  }, [store, view, place, placeAtRest]);

  const clearRest = useCallback(() => clearTimeout(restTimer.current), []);
  const followRef = useFollowView<HTMLDivElement>(follow, clearRest);
  const mergedListRef = useMemo(() => mergeRefs(listRef, followRef), [followRef]);
  const itemMountRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (node) place();
    },
    [place],
  );

  return (
    <div ref={mergedListRef}>
      {preview.map(({ proposalId }) => (
        <div key={proposalId} ref={itemMountRef} className="invisible absolute top-0 left-0 w-max">
          {render(proposalId)}
        </div>
      ))}
    </div>
  );
}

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
