/** A picture in OneNote as one on the canvas. */
import type { ImageElement, Point, Size } from '@/features/canvas';
import { newElement } from './newElement';
import type { ParsedImage } from './parsedSection';
import { HALF_INCH, round } from './units';

/** For pictures whose size OneNote does not tell. */
const MAX_NATURAL_WIDTH = 828;

export interface StoredPicture {
  assetId: string;
  /** In pixels. */
  size: Size;
}

/** The pictures of a page that could be stored, by their `image_index`. */
export type StoredPictures = ReadonlyMap<number, StoredPicture>;

/** Null if the picture could not be stored. */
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

/** Where OneNote tells only one side or none, the picture keeps its proportions. */
function sizeOnCanvas({ width, height }: ParsedImage, natural: Size): Size {
  const proportions = natural.width / natural.height;
  if (height !== null) {
    const known = height * HALF_INCH;
    return { width: width === null ? known * proportions : width * HALF_INCH, height: known };
  }
  const known = width === null ? Math.min(natural.width, MAX_NATURAL_WIDTH) : width * HALF_INCH;
  return { width: known, height: known / proportions };
}
