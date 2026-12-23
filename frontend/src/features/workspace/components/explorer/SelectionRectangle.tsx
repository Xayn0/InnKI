import { useExplorerDragStore } from '../../state/explorerDragStore';

/** The rectangle the user is drawing. Lies in the tree, so it scrolls along with the rows. */
export function SelectionRectangle() {
  const rectangle = useExplorerDragStore((s) => s.rectangle);
  if (!rectangle) return null;
  const { x, y, width, height } = rectangle;
  return (
    <div
      aria-hidden
      data-selection-rectangle
      style={{ translate: `${x}px ${y}px`, width, height }}
      className="pointer-events-none absolute top-0 left-0 z-10 rounded-[3px] border border-accent bg-accent-soft"
    />
  );
}
