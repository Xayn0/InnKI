/** Cursors drawn as SVG. All of them are visible on light and on dark paper. */

/**
 * For writing: a small dot where the ink will be. A crosshair is much larger than the line of a pen,
 * and as the system moves it ahead of the ink, it would flicker over what is being written.
 */
export const DOT_CURSOR = circleCursor(2.5, 'fill="gray" stroke="white"');

/** The size of the eraser. */
export function ringCursor(radius: number): string {
  return circleCursor(radius, 'fill="white" fill-opacity=".5" stroke="gray"');
}

function circleCursor(radius: number, style: string): string {
  const size = radius * 2 + 2;
  const center = size / 2;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">` +
    `<circle cx="${center}" cy="${center}" r="${radius}" ${style}/></svg>`;
  const hotspot = Math.floor(center);
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hotspot} ${hotspot}, crosshair`;
}
