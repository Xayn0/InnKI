import { useEffect } from 'react';
import type { SceneStore } from '../state/sceneStore';
import { useToolStore } from '../state/toolStore';

/** Only the lasso can act on a selection, so picking another tool clears it. */
export function useDeselectOnToolChange(store: SceneStore): void {
  useEffect(
    () =>
      useToolStore.subscribe(({ tool }, previous) => {
        if (tool !== previous.tool && tool !== 'lasso') store.getState().setSelection([]);
      }),
    [store],
  );
}
