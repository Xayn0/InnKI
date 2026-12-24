/** Pictures of a document, and canvases as files. */
import type { AssetStore } from '@/services/persistence';

export interface Picture {
  bitmap: ImageBitmap;
  isPhoto: boolean;
}

/** Null when its file is gone or broken. */
export async function loadPicture(assets: AssetStore, assetId: string): Promise<Picture | null> {
  try {
    const file = await assets.get(assetId);
    return { bitmap: await createImageBitmap(file), isPhoto: file.type === 'image/jpeg' };
  } catch (error) {
    console.error('A picture could not be loaded', error);
    return null;
  }
}

export async function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png'): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
  // Safari on iPads and iPhones frees the memory of a canvas late, and there is not much of it.
  canvas.width = 0;
  if (!blob) throw new Error('The canvas could not be exported as an image.');
  return blob;
}
