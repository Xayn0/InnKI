import type { SceneStore } from '../state/sceneStore';
import { useToolStore } from '../state/toolStore';

export function attachDeselectOnToolChange(store: SceneStore): () => void {
  return useToolStore.subscribe(({ tool }, previous) => {
    if (tool !== previous.tool && tool !== 'lasso') store.getState().setSelection([]);
  });
}
