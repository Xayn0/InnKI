import type { Point } from '@/features/canvas/model/types';
import { startAutoScroll } from '@/shared/lib/autoScroll';
import { trackDrag } from '@/shared/lib/trackDrag';
import { dismissMoveMessage, moveItems } from '../../actions/moveItems';
import type { ExplorerRow, LibraryItem } from '../../model/library';
import { checkMove, dropFolderId } from '../../model/moving';
import { useExplorerDragStore, type ItemDropTarget } from '../../state/explorerDragStore';
import { selectForAction, useExplorerStore } from '../../state/explorerStore';
import { useLibraryStore } from '../../state/libraryStore';
import { currentRoot } from '../../state/placeStore';
import { createFolderOpener } from './createFolderOpener';
import { isBeside, isInside, rowAt, type ExplorerSurface } from './explorerSurface';

const SLOP_PX = 5;
const TOUCH_SLOP_PX = 8;
const TOUCH_HOLD_MS = 250;

export function startItemDrag(
  press: PointerEvent,
  item: LibraryItem,
  surface: ExplorerSurface,
): void {
  const { scroller, tree } = surface;
  const isTouch = press.pointerType === 'touch';
  const folderOpener = createFolderOpener();
  let items: LibraryItem[] = [];
  let pointer: Point = { x: press.clientX, y: press.clientY };
  let target: ItemDropTarget | null = null;
  let stopScrolling = () => {};

  const update = () => {
    if (isInside(scroller, pointer)) {
      const row = rowAt(surface, pointer.y);
      target = findTarget(items, row, target);
      folderOpener.hover(isIntoItself(target) ? null : row);
    } else {
      target = null;
      folderOpener.hover(null);
    }
    useExplorerDragStore.setState({ drag: { items, pointer, target } });
  };

  trackDrag(press, {
    slop: isTouch ? TOUCH_SLOP_PX : SLOP_PX,
    holdMs: isTouch ? TOUCH_HOLD_MS : 0,
    surface: tree,
    onStart: () => {
      useExplorerStore.setState({ openMenu: null });
      dismissMoveMessage();
      items = selectForAction(item);
      const getPointerY = () => (isBeside(scroller, pointer) ? null : pointer.y);
      stopScrolling = startAutoScroll(scroller, getPointerY, update);
    },
    onMove: (moved) => {
      pointer = moved;
      update();
    },
    onEnd: (outcome) => {
      stopScrolling();
      folderOpener.stop();
      useExplorerDragStore.setState({ drag: null });
      if (outcome === 'dropped' && target) void moveItems(items, target.folderId);
    },
  });
}

function findTarget(
  items: LibraryItem[],
  row: ExplorerRow | null,
  previous: ItemDropTarget | null,
): ItemDropTarget {
  const folderId = dropFolderId(row, currentRoot());
  if (previous?.folderId === folderId) return previous;
  return { folderId, check: checkMove(items, folderId, useLibraryStore.getState().folders) };
}

function isIntoItself({ check }: ItemDropTarget): boolean {
  return check.type === 'blocked' && check.reason === 'into-itself';
}
