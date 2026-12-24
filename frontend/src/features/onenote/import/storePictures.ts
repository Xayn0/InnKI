/** Stores the pictures of a page. One that the browser cannot show, or that is refused, is left out. */
import type { Size } from '@/features/canvas';
import type { AssetStore } from '@/services/persistence';
import type { StoredPicture } from '../model/mapPicture';
import type { ImageExtension, ParsedImage, ParsedPage } from '../model/parsedSection';

const CONTENT_TYPES: Record<ImageExtension, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
};

export function imagesOnPage({ images, outlines }: ParsedPage): ParsedImage[] {
  const inOutlines = outlines
    .flatMap(({ blocks }) => blocks)
    .flatMap((block) => (block.kind === 'image' ? [block.image] : []));
  return [...images, ...inOutlines];
}

/** `files` are those of the whole section. The result has the pictures by their `image_index`. */
export async function storePictures(
  images: readonly ParsedImage[],
  files: readonly ArrayBuffer[],
  assets: AssetStore,
): Promise<Map<number, StoredPicture>> {
  const stored = new Map<number, StoredPicture>();
  for (const { image_index, extension } of images) {
    const contentType = CONTENT_TYPES[extension];
    const file = new Blob(files.slice(image_index, image_index + 1), { type: contentType });
    try {
      const size = await readSize(file);
      stored.set(image_index, { assetId: await assets.put(file, { contentType }), size });
    } catch (error) {
      console.warn('A picture from OneNote was left out', error);
    }
  }
  return stored;
}

async function readSize(picture: Blob): Promise<Size> {
  const bitmap = await createImageBitmap(picture);
  const { width, height } = bitmap;
  bitmap.close();
  return { width, height };
}
