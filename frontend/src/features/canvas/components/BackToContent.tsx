import { Button } from '@/shared/ui';
import { useCanvas } from '../hooks/canvasContext';
import { useIsOffContent } from '../hooks/useIsOffContent';

export function BackToContent() {
  const { camera } = useCanvas();
  if (!useIsOffContent()) return null;

  return (
    <div className="pointer-events-none absolute inset-x-2 top-17 flex justify-center">
      <Button
        size="sm"
        className="pointer-events-auto shadow-popover"

        onMouseDown={(event) => event.preventDefault()}
        onClick={() => camera.returnToContent()}
      >
        Back to your notes
      </Button>
    </div>
  );
}
