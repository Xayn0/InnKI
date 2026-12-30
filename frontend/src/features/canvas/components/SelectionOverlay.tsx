import { useCallback, useRef } from 'react';
import { useCanvas } from '../hooks/canvasContext';
import { useFollowView } from '../hooks/useFollowView';
import { worldToScreen } from '../model/camera';
import { pickElements } from '../model/elements';
import { canScaleElements, type ResizeCorner } from '../model/scale';
import { resizeCornerPositions, selectionScreenRect } from '../state/selectionBounds';

const RESIZE_CORNERS: readonly ResizeCorner[] = ['nw', 'ne', 'sw', 'se'];

export function SelectionOverlay() {
  const { store, view } = useCanvas();
  const lassoRef = useRef<SVGPolygonElement>(null);
  const boxRef = useRef<SVGRectElement>(null);
  const handleRefs = useRef<Partial<Record<ResizeCorner, SVGCircleElement | null>>>({});

  const follow = useCallback(() => {
    const { interaction, camera } = view.getState();
    const path = interaction.kind === 'lassoing' ? interaction.path : [];
    const points = path.map((point) => worldToScreen(camera, point));
    lassoRef.current?.setAttribute('points', points.map(({ x, y }) => `${x},${y}`).join(' '));

    const box = boxRef.current;
    const rect = selectionScreenRect(store, view);
    if (box) {
      box.style.display = rect ? '' : 'none';
      if (rect) {
        box.setAttribute('x', String(rect.x));
        box.setAttribute('y', String(rect.y));
        box.setAttribute('width', String(rect.width));
        box.setAttribute('height', String(rect.height));
      }
    }

    const { scene, selection } = store.getState();
    const showHandles =
      rect !== null &&
      interaction.kind !== 'moving' &&
      interaction.kind !== 'lassoing' &&
      canScaleElements(pickElements(scene, selection));
    const positions = rect ? resizeCornerPositions(rect) : null;
    for (const corner of RESIZE_CORNERS) {
      const handle = handleRefs.current[corner];
      if (!handle) continue;
      handle.style.display = showHandles && positions ? '' : 'none';
      if (!showHandles || !positions) continue;
      handle.setAttribute('cx', String(positions[corner].x));
      handle.setAttribute('cy', String(positions[corner].y));
    }
  }, [store, view]);
  const svgRef = useFollowView<SVGSVGElement>(follow);

  return (
    <svg ref={svgRef} aria-hidden className="pointer-events-none absolute inset-0 size-full">
      <polygon
        ref={lassoRef}
        className="fill-accent-soft stroke-accent"
        strokeWidth={1.5}
        strokeDasharray="5 5"
        strokeLinejoin="round"
      />
      <rect
        ref={boxRef}
        rx={6}
        className="fill-none stroke-accent"
        strokeWidth={1.5}
        strokeDasharray="5 5"
      />
      {RESIZE_CORNERS.map((corner) => (
        <circle
          key={corner}
          ref={(node) => {
            handleRefs.current[corner] = node;
          }}
          data-resize-handle={corner}
          r={5}
          strokeWidth={1.75}
          className="fill-surface-raised stroke-accent"
          style={{ display: 'none' }}
        />
      ))}
    </svg>
  );
}
