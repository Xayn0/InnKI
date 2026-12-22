/** Explains the example a first-time visitor starts with, for as long as it is on the canvas. */
import { useStore } from 'zustand';
import { RemoveElementsCommand, type SceneStore } from '@/features/canvas';
import { Button } from '@/shared/ui';
import { exampleElementIds } from '../../example/exampleDraft';

export function ExampleNotice({ store }: { store: SceneStore }) {
  const hasExample = useStore(store, ({ scene }) => exampleElementIds(scene).length > 0);
  if (!hasExample) return null;

  // A command, so that clearing can be undone like everything else.
  const clear = () => {
    const { scene, execute } = store.getState();
    execute(RemoveElementsCommand.fromScene(scene, exampleElementIds(scene), 'Clear example'));
  };

  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] flex justify-center">
      <div className="pointer-events-auto flex max-w-lg items-center gap-3 rounded-lg bg-surface-raised py-2 pr-2 pl-4 shadow-popover">
        <p className="text-pretty">
          <span className="font-medium">This is an example.</span>{' '}
          <span className="text-fg-muted">
            Write a problem by hand, ask InnKI, and the answer appears next to it.
          </span>
        </p>
        <Button variant="primary" onClick={clear}>
          Clear and start
        </Button>
      </div>
    </div>
  );
}
