import type { ReactNode } from 'react';
import type { Camera } from '../model/types';
import type { SceneStore } from '../state/sceneStore';
import { CanvasStage } from './CanvasStage';

export interface CanvasViewProps {
  documentId: string;
  store: SceneStore;
  initialCamera: Camera | null;
  /** Called as the camera moves (callers debounce before persisting). */
  onCameraChange?: (camera: Camera) => void;
  /** Rendered at the top-right of each pending AI proposal (the accept/reject pill). */
  renderPreviewActions?: (proposalId: string) => ReactNode;
  /** The user tapped "Ask AI" on the current selection; `anchor` is its screen rect. */
  onAskAboutSelection?: (anchor: DOMRect) => void;
  /** More entries for the canvas menu. */
  menuItems?: ReactNode;
  /** More buttons for the toolbar of the selection. */
  selectionActions?: ReactNode;
}

/** The ink canvas for one document. A different document gets a fresh camera and engine. */
export function CanvasView(props: CanvasViewProps) {
  return <CanvasStage key={props.documentId} {...props} />;
}
