import { Button } from '@/shared/ui';
import { useCanvas } from '../hooks/canvasContext';
import { useIsOffContent } from '../hooks/useIsOffContent';

/** Shown on empty paper, so that nobody takes notes that are out of sight for lost. */
export function BackToContent() {
  const { store, camera } = useCanvas();
  if (!useIsOffContent()) return null;

  return (
    // Below the toolbar. The bottom of the canvas belongs to notices.
    <div className="pointer-events-none absolute inset-x-2 top-17 flex justify-center">
      <Button
        size="sm"
        className="pointer-events-auto shadow-popover"
        // Like the toolbar, it leaves the keyboard focus where it is.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => camera.returnTo(store.getState().scene)}
      >
        Back to your notes
      </Button>
    </div>
  );
}
