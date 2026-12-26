import { useEffect } from 'react';
import type { SceneStore } from '../state/sceneStore';
import { useToolStore } from '../state/toolStore';

export function useDeselectOnToolChange(store: SceneStore): void {
  useEffect(
    () =>
      useToolStore.subscribe(({ tool }, previous) => {
        if (tool !== previous.tool && tool !== 'lasso') store.getState().setSelection([]);
      }),
    [store],
  );
}
