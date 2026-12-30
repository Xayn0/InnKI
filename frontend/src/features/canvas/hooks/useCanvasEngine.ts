import type { RefObject } from 'react';
import { toast } from '@/shared/ui';
import { PointerRouter } from '../engine/input/PointerRouter';
import { Renderer } from '../engine/Renderer';
import { claimKeyboard, releaseKeyboard } from '../state/keyboardFocus';
import { useToolStore } from '../state/toolStore';
import { createTools } from '../tools/createTools';
import type { CanvasContextValue } from './canvasContext';

export interface CanvasNodes {
  root: HTMLDivElement;
  surface: HTMLDivElement | null;
  backdrop: HTMLCanvasElement | null;
  ink: HTMLCanvasElement | null;
  live: HTMLCanvasElement | null;
}

export function attachCanvasEngine(
  { root, surface, backdrop, ink, live }: CanvasNodes,
  { store, view, camera }: CanvasContextValue,
  routerRef: RefObject<PointerRouter | null>,
): () => void {
  const renderer =
    backdrop && ink && live ? new Renderer({ backdrop, ink, live }, store, view) : null;
  let router: PointerRouter | null = null;
  if (surface) {
    const settings = useToolStore;
    router = new PointerRouter({
      surface,
      store,
      view,
      camera,
      settings,
      tools: createTools({ store, view, camera, settings }),
      onPress: () => {
        claimKeyboard(root);
        surface.focus({ preventScroll: true });
      },
      onUndoTap: () => {
        const redo = () => store.getState().redo();
        toast.info('Undone', { id: 'undo-tap', action: { label: 'Redo', onClick: redo } });
      },
    });
    routerRef.current = router;
    claimKeyboard(root);
  }
  return () => {
    if (router) {
      router.dispose();
      camera.stop();
      releaseKeyboard(root);
      routerRef.current = null;
    }
    renderer?.dispose();
  };
}
