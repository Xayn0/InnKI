import type { ReactNode } from 'react';
import type { Camera } from '../model/types';
import type { SceneStore } from '../state/sceneStore';
import { CanvasStage } from './CanvasStage';

export interface CanvasViewProps {
  documentId: string;
  store: SceneStore;
  initialCamera: Camera | null;

  onCameraChange?: (camera: Camera) => void;

  renderPreviewActions?: (proposalId: string) => ReactNode;

  onAskAboutSelection?: (anchor: DOMRect) => void;

  menuItems?: ReactNode;

  selectionActions?: ReactNode;
}

export function CanvasView(props: CanvasViewProps) {
  return <CanvasStage key={props.documentId} {...props} />;
}
