import { useCallback, useMemo, useRef, useState } from 'react';
import { CameraController } from '../engine/CameraController';
import type { PointerRouter } from '../engine/input/PointerRouter';
import { CanvasContext } from '../hooks/canvasContext';
import { attachCanvasEngine } from '../hooks/useCanvasEngine';
import { attachCanvasHandle } from '../hooks/useCanvasHandle';
import { attachCanvasKeyboard } from '../hooks/useCanvasKeyboard';
import { attachCanvasClipboard } from '../hooks/useClipboard';
import { attachDeselectOnToolChange } from '../hooks/useDeselectOnToolChange';
import { attachReportCamera } from '../hooks/useReportCamera';
import { attachViewport } from '../hooks/useViewport';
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

  const surface = useRef<HTMLDivElement | null>(null);
  const backdrop = useRef<HTMLCanvasElement>(null);
  const ink = useRef<HTMLCanvasElement>(null);
  const live = useRef<HTMLCanvasElement>(null);
  const routerRef = useRef<PointerRouter | null>(null);
  const onCameraChangeRef = useRef(onCameraChange);
  const hasSavedCamera = initialCamera !== null;

  const surfaceRef = useCallback(
    (node: HTMLDivElement | null) => {
      surface.current = node;
      onCameraChangeRef.current = onCameraChange;
    },
    [onCameraChange],
  );

  const stageRef = useCallback(
    (root: HTMLDivElement | null) => {
      if (!root) return;
      const detachViewport = attachViewport(root, context, hasSavedCamera);
      const detachEngine = attachCanvasEngine(
        {
          root,
          surface: surface.current,
          backdrop: backdrop.current,
          ink: ink.current,
          live: live.current,
        },
        context,
        routerRef,
      );
      const detachKeyboard = attachCanvasKeyboard(root, routerRef, context);
      const detachClipboard = attachCanvasClipboard(root, context);
      const detachHandle = attachCanvasHandle(documentId, root, context);
      const detachDeselect = attachDeselectOnToolChange(context.store);
      const detachReportCamera = attachReportCamera(context, hasSavedCamera, onCameraChangeRef);
      return () => {
        detachReportCamera();
        detachDeselect();
        detachHandle();
        detachClipboard();
        detachKeyboard();
        detachEngine();
        detachViewport();
      };
    },
    [documentId, context, hasSavedCamera],
  );

  return (
    <CanvasContext value={context}>
      <div
        ref={stageRef}

        className="@container relative isolate size-full overflow-clip bg-paper select-none [-webkit-touch-callout:none]"
      >
        <canvas ref={backdrop} className={LAYER} />
        <ContentLayer />
        <canvas ref={ink} className={LAYER} />
        <canvas ref={live} className={LAYER} />
        <PaperEdges />
        <SelectionOverlay />
        <div
          ref={surfaceRef}
          role="application"
          aria-label="Canvas"
          tabIndex={0}

          onPointerDown={({ currentTarget }) => (currentTarget.dataset.pointer = '')}
          onBlur={({ currentTarget }) => delete currentTarget.dataset.pointer}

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
