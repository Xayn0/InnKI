import { renderSnapshot, sceneElements, type SceneData } from '@/features/canvas';
import { findAnnotatedPages } from './planPictures';

const LONGEST_SIDE_PX = 1600;

export async function renderAnnotatedPages(
  scene: SceneData,
  hasFile: (assetId: string) => boolean,
): Promise<Map<string, string>> {
  const images = new Map<string, string>();

  for (const page of findAnnotatedPages(sceneElements(scene), hasFile)) {
    const onlyPage = { ...scene, elements: { [page.id]: page }, order: [page.id] };
    const { mediaType, imageBase64 } = await renderSnapshot(
      { scene: onlyPage, preview: [] },
      page,
      { maxSidePx: LONGEST_SIDE_PX },
    );
    images.set(page.id, `data:${mediaType};base64,${imageBase64}`);
  }
  return images;
}
