import { useMemo, useRef, useState } from 'react';
import { CameraController } from '../engine/CameraController';
import { CanvasContext } from '../hooks/canvasContext';
import { useCanvasEngine } from '../hooks/useCanvasEngine';
import { useCanvasHandle } from '../hooks/useCanvasHandle';
import { useCanvasKeyboard } from '../hooks/useCanvasKeyboard';
import { useClipboard } from '../hooks/useClipboard';
import { useDeselectOnToolChange } from '../hooks/useDeselectOnToolChange';
import { useReportCamera } from '../hooks/useReportCamera';
import { useViewport } from '../hooks/useViewport';
import { ORIGIN_CAMERA } from '../model/homeCamera';
import { createViewStore } from '../state/viewStore';
import { BackToContent } from './BackToContent';
import { CanvasToolbar } from './CanvasToolbar';
import type { CanvasViewProps } from './CanvasView';
import { ContentLayer } from './ContentLayer';
import { PaperEdges } from './PaperEdges';
import { PreviewActions } from './PreviewActions';
import { SelectionOverlay } from './SelectionOverlay';
import { SelectionToolbar } from './SelectionToolbar';
import { TextEditor } from './TextEditor';

const LAYER = 'pointer-events-none absolute top-0 left-0';

/**
 * Stacks the layers of a canvas, back to front, and connects them to the engine. React renders
 * this once; drawing, panning and zooming happen in the engine and through refs.
 */
export function CanvasStage({
  documentId,
  store,
  initialCamera,
  onCameraChange,
  renderPreviewActions,
  onAskAboutSelection,
  menuItems,
  selectionActions,
}: CanvasViewProps) {
  const [view] = useState(() => createViewStore(initialCamera ?? ORIGIN_CAMERA));
  const [camera] = useState(() => new CameraController(store, view));
  const context = useMemo(() => ({ store, view, camera }), [store, view, camera]);

  const root = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLCanvasElement>(null);
  const ink = useRef<HTMLCanvasElement>(null);
  const live = useRef<HTMLCanvasElement>(null);

  useViewport(root, context, initialCamera !== null);
  const router = useCanvasEngine({ root, surface, backdrop, ink, live }, context);
  useCanvasKeyboard(root, router, context);
  useClipboard(root, context);
  useCanvasHandle(documentId, root, context);
  useDeselectOnToolChange(store);

  useReportCamera(context, initialCamera, onCameraChange);

  return (
    <CanvasContext value={context}>
      <div
        ref={root}
        // Clipped rather than hidden: browsers scroll hidden overflow to show the text cursor.
        className="@container relative isolate size-full overflow-clip bg-paper select-none [-webkit-touch-callout:none]"
      >
        <canvas ref={backdrop} className={LAYER} />
        <ContentLayer />
        <canvas ref={ink} className={LAYER} />
        <canvas ref={live} className={LAYER} />
        <PaperEdges />
        <SelectionOverlay />
        <div
          ref={surface}
          role="application"
          aria-label="Canvas"
          tabIndex={0}
          // The outline is for the keyboard, and goes once the user draws. Browsers would keep it.
          onPointerDown={({ currentTarget }) => (currentTarget.dataset.pointer = '')}
          onBlur={({ currentTarget }) => delete currentTarget.dataset.pointer}
          // Drawn inside, because the canvas fills its pane.
          className="absolute inset-0 touch-none -outline-offset-2 data-pointer:outline-none"
        />
        <TextEditor surface={surface} />
        {renderPreviewActions && <PreviewActions render={renderPreviewActions} />}
        <SelectionToolbar onAsk={onAskAboutSelection} actions={selectionActions} />
        <BackToContent />
        <CanvasToolbar menuItems={menuItems} />
      </div>
    </CanvasContext>
  );
}
