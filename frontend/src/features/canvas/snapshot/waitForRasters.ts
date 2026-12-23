import { getRasterProvider, type RasterElement } from '../engine/rasterProviders';

/** A snapshot with a page still blank beats making the user wait any longer. */
const TIMEOUT_MS = 5000;

/** Resolves once every element's bitmap is there at `scale` or has failed, or after a timeout. */
export function waitForRasters(elements: readonly RasterElement[], scale: number): Promise<void> {
  const isReady = () =>
    elements.every((element) => {
      const provider = getRasterProvider(element.type);
      if (!provider || provider.getRaster(element, scale) !== null) return true;
      return provider.hasFailed?.(element) ?? false;
    });
  if (isReady()) return Promise.resolve();

  return new Promise((resolve) => {
    const providers = new Set(elements.flatMap(({ type }) => getRasterProvider(type) ?? []));
    const unsubscribers = [...providers].map((provider) =>
      provider.subscribe(() => {
        if (isReady()) finish();
      }),
    );
    const timer = setTimeout(finish, TIMEOUT_MS);
    function finish() {
      clearTimeout(timer);
      unsubscribers.forEach((unsubscribe) => unsubscribe());
      resolve();
    }
  });
}
