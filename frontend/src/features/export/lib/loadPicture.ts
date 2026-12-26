import type { AssetStore } from '@/services/persistence';

export interface Picture {
  bitmap: ImageBitmap;
  isPhoto: boolean;
}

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

  canvas.width = 0;
  if (!blob) throw new Error('The canvas could not be exported as an image.');
  return blob;
}
