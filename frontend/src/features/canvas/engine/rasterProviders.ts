/**
 * Registry of raster providers (dependency inversion for bitmap content).
 *
 * The canvas renders `pdf-page` and `image` elements without knowing about pdf.js or the asset
 * store: it asks the provider registered for the element type for a bitmap at the resolution it
 * needs. The PDF feature registers the providers at startup.
 */
import type { ImageElement, PdfPageElement, Rect } from '../model/types';

export type RasterElement = PdfPageElement | ImageElement;

/** A bitmap of a part of an element, sharper than the bitmap of the whole element. */
export interface RasterDetail {
  image: CanvasImageSource;
  /** The part it shows, in world units from the element's top-left corner. */
  area: Rect;
}

export interface RasterProvider {
  /**
   * A drawable for `element` rendered at roughly `pixelsPerWorldUnit` device pixels per world
   * unit, or null while it is still loading (the provider then notifies subscribers when ready).
   */
  getRaster(element: RasterElement, pixelsPerWorldUnit: number): CanvasImageSource | null;
  /**
   * For elements whose whole bitmap cannot be large enough at high zoom: sharper details to draw
   * over it, in this order. `visible` is the part on screen, in world units from the element's
   * top-left corner; the details may cover only some of it while more are loading. Like
   * `getRaster`, call it on every redraw and do not keep the result.
   */
  getDetails?(
    element: RasterElement,
    visible: Rect,
    pixelsPerWorldUnit: number,
  ): readonly RasterDetail[];
  /** True when rendering the element keeps failing, so there is no use in waiting for a raster. */
  hasFailed?(element: RasterElement): boolean;
  /** Notified when a raster becomes available or has failed for good, so canvases can redraw. */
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
