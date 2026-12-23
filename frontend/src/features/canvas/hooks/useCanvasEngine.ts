import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { toast } from '@/shared/ui';
import { PointerRouter } from '../engine/input/PointerRouter';
import { Renderer } from '../engine/Renderer';
import { claimKeyboard, releaseKeyboard } from '../state/keyboardFocus';
import { useToolStore } from '../state/toolStore';
import { createTools } from '../tools/createTools';
import type { CanvasContextValue } from './canvasContext';

/** The DOM nodes the engine works on. All are rendered by CanvasStage. */
export interface CanvasNodes {
  root: RefObject<HTMLDivElement | null>;
  surface: RefObject<HTMLDivElement | null>;
  backdrop: RefObject<HTMLCanvasElement | null>;
  ink: RefObject<HTMLCanvasElement | null>;
  live: RefObject<HTMLCanvasElement | null>;
}

/** Runs the renderer and the input handling of one canvas while it is mounted. */
export function useCanvasEngine(
  { root, surface, backdrop, ink, live }: CanvasNodes,
  { store, view, camera }: CanvasContextValue,
): RefObject<PointerRouter | null> {
  const routerRef = useRef<PointerRouter | null>(null);

  useLayoutEffect(() => {
    if (!backdrop.current || !ink.current || !live.current) return;
    const layers = { backdrop: backdrop.current, ink: ink.current, live: live.current };
    const renderer = new Renderer(layers, store, view);
    return () => renderer.dispose();
  }, [backdrop, ink, live, store, view]);

  useEffect(() => {
    const rootNode = root.current;
    const surfaceNode = surface.current;
    if (!rootNode || !surfaceNode) return;
    const settings = useToolStore;
    const router = new PointerRouter({
      surface: surfaceNode,
      store,
      view,
      camera,
      settings,
      tools: createTools({ store, view, camera, settings }),
      onPress: () => {
        claimKeyboard(rootNode);
        surfaceNode.focus({ preventScroll: true });
      },
      onUndoTap: () => {
        const redo = () => store.getState().redo();
        toast.info('Undone', { id: 'undo-tap', action: { label: 'Redo', onClick: redo } });
      },
    });
    routerRef.current = router;
    claimKeyboard(rootNode);
    return () => {
      router.dispose();
      camera.stop();
      releaseKeyboard(rootNode);
      routerRef.current = null;
    };
  }, [root, surface, store, view, camera]);

  return routerRef;
}
