export interface Bitmap {
  width: number;
  height: number;

  pixels: Uint8Array;
}

export function thin(bitmap: Bitmap): Bitmap {
  const { width, height } = bitmap;
  const pixels = Uint8Array.from(bitmap.pixels);

  const around = [-width, -width + 1, 1, width + 1, width, width - 1, -1, -width - 1];

  const isRemovable = (index: number, isFirstPass: boolean): boolean => {
    const ring = around.map((offset) => pixels[index + offset] ?? 0);
    const count = ring.reduce((sum, pixel) => sum + pixel, 0);

    if (count < 2 || count > 6) return false;
    const starts = ring.filter((pixel, i) => !pixel && ring[(i + 1) % ring.length]).length;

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
