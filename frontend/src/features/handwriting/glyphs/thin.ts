/** Reduces shapes in a bitmap to lines that are one pixel wide (Zhang and Suen, 1984). */

export interface Bitmap {
  width: number;
  height: number;
  /** Row by row, 1 where there is ink. The outermost pixels must be empty. */
  pixels: Uint8Array;
}

/** Takes pixels off the edges of a shape, from two sides in turn, until only its middle is left. */
export function thin(bitmap: Bitmap): Bitmap {
  const { width, height } = bitmap;
  const pixels = Uint8Array.from(bitmap.pixels);
  // Clockwise, starting above.
  const around = [-width, -width + 1, 1, width + 1, width, width - 1, -1, -width - 1];

  const isRemovable = (index: number, isFirstPass: boolean): boolean => {
    const ring = around.map((offset) => pixels[index + offset] ?? 0);
    const count = ring.reduce((sum, pixel) => sum + pixel, 0);
    // An end of a line has one neighbor, the inside of a shape has all of them.
    if (count < 2 || count > 6) return false;
    const starts = ring.filter((pixel, i) => !pixel && ring[(i + 1) % ring.length]).length;
    // With more than one group of neighbors, the pixel connects them.
    if (starts !== 1) return false;
    const [above, , right, , below, , left] = ring;
    return isFirstPass
      ? !(above && right && below) && !(right && below && left)
      : !(above && right && left) && !(above && below && left);
  };

  for (let changed = true; changed;) {
    changed = false;
    for (const isFirstPass of [true, false]) {
      const removed: number[] = [];
      for (let index = width; index < width * (height - 1); index += 1) {
        if (pixels[index] && isRemovable(index, isFirstPass)) removed.push(index);
      }
      for (const index of removed) pixels[index] = 0;
      changed ||= removed.length > 0;
    }
  }
  return { width, height, pixels };
}
