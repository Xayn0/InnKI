import type { ImageElement, Point, Size } from '@/features/canvas';
import { newElement, HALF_INCH, round } from './oneNoteHelpers';
import type { ParsedImage } from './parsedSection';

const MAX_NATURAL_WIDTH = 828;

export interface StoredPicture {
  assetId: string;

  size: Size;
}

export type StoredPictures = ReadonlyMap<number, StoredPicture>;

export function mapPicture(
  image: ParsedImage,
  pictures: StoredPictures,
  at: Point,
): ImageElement | null {
  const picture = pictures.get(image.image_index);
  if (!picture) return null;
  const { width, height } = sizeOnCanvas(image, picture.size);
  return {
    ...newElement(),
    type: 'image',
    x: round(at.x),
    y: round(at.y),
    width: round(width),
    height: round(height),
    assetId: picture.assetId,
  };
}

function sizeOnCanvas({ width, height }: ParsedImage, natural: Size): Size {
  const proportions = natural.width / natural.height;
  if (height !== null) {
    const known = height * HALF_INCH;
    return { width: width === null ? known * proportions : width * HALF_INCH, height: known };
  }
  const known = width === null ? Math.min(natural.width, MAX_NATURAL_WIDTH) : width * HALF_INCH;
  return { width: known, height: known / proportions };
}
