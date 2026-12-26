import type { ImageElement, PdfPageElement, Rect } from '../model/types';

export type RasterElement = PdfPageElement | ImageElement;

export interface RasterDetail {
  image: CanvasImageSource;

  area: Rect;
}

export interface RasterProvider {
  getRaster(element: RasterElement, pixelsPerWorldUnit: number): CanvasImageSource | null;

  getDetails?(
    element: RasterElement,
    visible: Rect,
    pixelsPerWorldUnit: number,
  ): readonly RasterDetail[];

  hasFailed?(element: RasterElement): boolean;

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
