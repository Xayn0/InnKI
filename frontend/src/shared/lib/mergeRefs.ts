import type { Ref, RefCallback } from 'react';

type Cleanup = () => void;

export function mergeRefs<T>(...refs: Array<Ref<T> | undefined>): RefCallback<T> {
  return (node: T | null) => {
    if (node === null) {
      for (const ref of refs) {
        if (!ref) continue;
        if (typeof ref === 'function') ref(null);
        else ref.current = null;
      }
      return;
    }
    const cleanups: Cleanup[] = [];
    for (const ref of refs) {
      if (!ref) continue;
      if (typeof ref === 'function') {
        const cleanup = ref(node);
        if (typeof cleanup === 'function') cleanups.push(cleanup);
        else cleanups.push(() => ref(null));
      } else {
        ref.current = node;
        cleanups.push(() => {
          ref.current = null;
        });
      }
    }
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  };
}
