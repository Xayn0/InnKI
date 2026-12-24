/** Renders documents that are not open as pictures, in which blocks appear as readable text. */
import { renderSnapshot, type CanvasSnapshot, type Rect, type SceneData } from '@/features/canvas';
import { LEGEND_HEIGHT, paintAiHighlights, paintBlockFrames, paintLegend } from './paintPicture';
import { sceneForPicture, type PictureMode } from './pictureScene';
import { PICTURE_SIDE_PX, type PicturePart } from './planPictures';

export interface RenderedPart {
  bounds: Rect;
  /** PNG files. The second one highlights what the AI made, if it made anything in this part. */
  normal: Uint8Array;
  ai?: Uint8Array;
}

/** A picture of a part of a document. */
export function renderPart(
  scene: SceneData,
  area: Rect,
  maxSidePx: number,
  mode: PictureMode = 'normal',
): Promise<CanvasSnapshot> {
  return renderSnapshot({ scene: sceneForPicture(scene, mode), preview: [] }, area, { maxSidePx });
}

export async function renderDocumentPictures(
  scene: SceneData,
  parts: readonly PicturePart[],
): Promise<RenderedPart[]> {
  const rendered: RenderedPart[] = [];
  // One after the other, because each of them takes a lot of memory for a moment.
  for (const { bounds, hasAi } of parts) {
    rendered.push({
      bounds,
      normal: await renderPng(scene, bounds, 'normal'),
      ai: hasAi ? await renderPng(scene, bounds, 'ai') : undefined,
    });
  }
  return rendered;
}

async function renderPng(scene: SceneData, area: Rect, mode: PictureMode): Promise<Uint8Array> {
  const snapshot = await renderPart(scene, area, PICTURE_SIDE_PX, mode);
  const top = mode === 'ai' ? LEGEND_HEIGHT : 0;
  const canvas = document.createElement('canvas');
  canvas.width = snapshot.widthPx;
  canvas.height = snapshot.heightPx + top;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser does not support 2D canvas rendering.');

  const image = await decodeSnapshot(snapshot);
  context.drawImage(image, 0, top);
  image.close();
  const view = { area, scale: snapshot.widthPx / area.width, top };
  paintBlockFrames(context, scene, view, mode);
  if (mode === 'ai') {
    paintAiHighlights(context, scene, view);
    paintLegend(context, canvas.width);
  }

  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  // Safari on iPads and iPhones frees the memory of a canvas late, and there is not much of it.
  canvas.width = 0;
  if (!png) throw new Error('The canvas could not be exported as an image.');
  return new Uint8Array(await png.arrayBuffer());
}

function decodeSnapshot({ imageBase64, mediaType }: CanvasSnapshot): Promise<ImageBitmap> {
  const bytes = Uint8Array.from(atob(imageBase64), (character) => character.charCodeAt(0));
  return createImageBitmap(new Blob([bytes], { type: mediaType }));
}
