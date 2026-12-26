import { rectFromPoints, type Point } from '@/features/canvas';
import { startAutoScroll } from '@/shared/lib/autoScroll';
import { clamp } from '@/shared/lib/clamp';
import { trackDrag } from '@/shared/lib/trackDrag';
import { addToSelection, NO_SELECTION, type Selection } from '../../model/explorerSelection';
import { rowsBetween, type RowSpan } from '../../model/rowGeometry';
import { useExplorerDragStore } from '../../state/explorerDragStore';
import { useExplorerStore } from '../../state/explorerStore';
import { focusItem, measureRows, type ExplorerSurface } from './explorerSurface';

const SLOP_PX = 5;

export function startRectangleSelection(press: PointerEvent, surface: ExplorerSurface): void {
  const { scroller, tree, getRows } = surface;
  const { select, selection: before } = useExplorerStore.getState();
  const isAdding = press.ctrlKey || press.metaKey || press.shiftKey;

  const start = toTreePoint(tree, { x: press.clientX, y: press.clientY });
  let pointer: Point = { x: press.clientX, y: press.clientY };
  let end = start;
  let touched: RowSpan | null = null;
  let stopScrolling = () => {};

  const rowAtEdge = (edge: 'start' | 'end') => {
    if (!touched) return null;
    const isDownward = start.y <= end.y;
    const index = isDownward === (edge === 'start') ? touched.first : touched.last;
    return getRows()[index]?.item.id ?? null;
  };

  const update = () => {
    end = toTreePoint(tree, pointer);
    useExplorerDragStore.setState({ rectangle: rectFromPoints(start, end) });

    const treeTop = tree.getBoundingClientRect().top;
    const metrics = measureRows(tree);
    const next = rowsBetween(start.y, end.y, { ...metrics, top: metrics.top - treeTop });
    if (next?.first === touched?.first && next?.last === touched?.last) return;
    touched = next;
    const rows = touched ? getRows().slice(touched.first, touched.last + 1) : [];
    const inside: Selection = {
      ids: new Set(rows.map(({ item }) => item.id)),
      anchorId: rowAtEdge('start'),
    };
    select(isAdding ? addToSelection(before, inside) : inside);
  };

  trackDrag(press, {
    slop: SLOP_PX,
    holdMs: 0,
    surface: tree,
    onStart: () => {
      if (!isAdding) select(NO_SELECTION);
      stopScrolling = startAutoScroll(scroller, () => pointer.y, update);
    },
    onMove: (moved) => {
      pointer = moved;
      update();
    },
    onEnd: (outcome) => {
      stopScrolling();
      useExplorerDragStore.setState({ rectangle: null });
      if (outcome === 'cancelled') return select(before);

      const lastId = rowAtEdge('end');
      if (lastId !== null) focusItem(tree, lastId, { preventScroll: true });
    },
  });
}

function toTreePoint(tree: HTMLElement, { x, y }: Point): Point {
  const { left, top, width, height } = tree.getBoundingClientRect();
  return { x: clamp(x - left, 0, width), y: clamp(y - top, 0, height) };
}
