/** Draws elements into PNG pictures on white, as planned in model/planPictures.ts. */
import { paintMarksOnWhite, prepareStrokePaths, type CanvasElement } from '@/features/canvas';
import type { AssetStore } from '@/services/persistence';
import { planPictures, type PicturePlan } from '../model/planPictures';
import { hasContent, type Step } from './buildPdf';
import { ExportError } from './ExportError';
import { canvasToBlob, loadPicture } from './loadPicture';
import { createContentRenderer, type ContentRenderer } from './renderContent';

export interface BuiltPictures {
  pictures: Blob[];
  /** How many pictures of the document could not be loaded and are missing. */
  missing: number;
}

export async function buildPictures(
  elements: readonly CanvasElement[],
  assets: AssetStore,
  step: Step,
  { split }: { split: boolean },
): Promise<BuiltPictures> {
  const plans = planPictures(elements, { split });
  if (plans.length === 0) throw new ExportError('There is nothing to make a picture of yet.');
  await prepareStrokePaths(elements.filter((element) => element.type === 'stroke'));
  const renderer = await createContentRenderer();
  const built: BuiltPictures = { pictures: [], missing: 0 };
  try {
    for (const [index, plan] of plans.entries()) {
      await step(index, plans.length);
      const onIt = new Set(plan.ids);
      const shown = elements.filter(({ id }) => onIt.has(id));
      built.missing += await paintPicture(built, plan, shown, assets, renderer);
    }
    return built;
  } finally {
    renderer.dispose();
  }
}

/** Returns how many images were missing. */
async function paintPicture(
  built: BuiltPictures,
  { area, scale }: PicturePlan,
  elements: readonly CanvasElement[],
  assets: AssetStore,
  renderer: ContentRenderer,
): Promise<number> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(area.width * scale);
  canvas.height = Math.floor(area.height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser does not support 2D canvas rendering.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const toWorld = () => context.setTransform(scale, 0, 0, scale, -area.x * scale, -area.y * scale);
  let missing = 0;

  // As on the canvas: pictures lie below typed content, and ink on top of both.
  for (const element of elements) {
    if (element.type !== 'image') continue;
    const picture = await loadPicture(assets, element.assetId);
    if (!picture) {
      missing += 1;
      continue;
    }
    toWorld();
    context.drawImage(picture.bitmap, element.x, element.y, element.width, element.height);
    picture.bitmap.close();
  }
  for (const element of elements) {
    if (!hasContent(element)) continue;
    const { image, area: box } = await renderer.render(element, scale);
    toWorld();
    context.drawImage(image, element.x + box.x, element.y + box.y, box.width, box.height);
    image.width = 0;
  }
  paintMarksOnWhite(context, { originX: area.x, originY: area.y, scale }, elements);
  built.pictures.push(await canvasToBlob(canvas));
  return missing;
}
