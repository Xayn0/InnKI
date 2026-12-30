import { useCallback, useRef } from 'react';
import { useCanvas } from '../hooks/canvasContext';
import { useFollowView } from '../hooks/useFollowView';
import { worldToScreen } from '../model/camera';
import { selectionScreenRect } from '../state/selectionBounds';

export function SelectionOverlay() {
  const { store, view } = useCanvas();
  const lassoRef = useRef<SVGPolygonElement>(null);
  const boxRef = useRef<SVGRectElement>(null);

  const follow = useCallback(() => {
    const { interaction, camera } = view.getState();
    const path = interaction.kind === 'lassoing' ? interaction.path : [];
    const points = path.map((point) => worldToScreen(camera, point));
    lassoRef.current?.setAttribute('points', points.map(({ x, y }) => `${x},${y}`).join(' '));

    const box = boxRef.current;
    const rect = selectionScreenRect(store, view);
    if (!box) return;
    box.style.display = rect ? '' : 'none';
    if (!rect) return;
    box.setAttribute('x', String(rect.x));
    box.setAttribute('y', String(rect.y));
    box.setAttribute('width', String(rect.width));
    box.setAttribute('height', String(rect.height));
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
    </svg>
  );
}
