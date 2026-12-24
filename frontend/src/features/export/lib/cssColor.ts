/** Turns any CSS color into numbers from 0 to 1, by letting the browser paint a pixel of it. */
export interface Rgba {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

export function createColorReader(): (color: string) => Rgba {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('This browser does not support 2D canvas rendering.');
  const known = new Map<string, Rgba>();

  return (color) => {
    let rgba = known.get(color);
    if (!rgba) {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = '#000000';
      // A color that the browser does not know leaves black, as on the canvas.
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [red = 0, green = 0, blue = 0, alpha = 0] = context.getImageData(0, 0, 1, 1).data;
      rgba = { red: red / 255, green: green / 255, blue: blue / 255, alpha: alpha / 255 };
      known.set(color, rgba);
    }
    return rgba;
  };
}
