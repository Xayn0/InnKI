/**
 * Registry of raster providers (dependency inversion for bitmap content).
 *
 * The canvas renders `pdf-page` and `image` elements without knowing about pdf.js or the asset
 * store: it asks the provider registered for the element type for a bitmap at the resolution it
 * needs. The PDF feature registers the providers at startup.
 */
import type { ImageElement, PdfPageElement } from '../model/types';

export type RasterElement = PdfPageElement | ImageElement;

export interface RasterProvider {
  /**
   * A drawable for `element` rendered at roughly `pixelsPerWorldUnit` device pixels per world
   * unit, or null while it is still loading (the provider then notifies subscribers when ready).
   */
  getRaster(element: RasterElement, pixelsPerWorldUnit: number): CanvasImageSource | null;
  /** Notified whenever a new raster becomes available, so canvases can redraw. */
  subscribe(listener: () => void): () => void;
}

const providers = new Map<RasterElement['type'], RasterProvider>();

export function registerRasterProvider(
  type: RasterElement['type'],
  provider: RasterProvider,
): void {
  providers.set(type, provider);
}

export function getRasterProvider(type: RasterElement['type']): RasterProvider | undefined {
  return providers.get(type);
}
