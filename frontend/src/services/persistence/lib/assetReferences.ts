/** Which files a document uses, and which become unused when documents are deleted. */
import type { SceneData } from '@/features/canvas/model/types';
import type { AssetStore } from '../types';

export interface AssetReferences {
  /** The document's own file (the original PDF). */
  assetId?: string;
  /** Files used by elements of its scene (pasted images, PDF pages). */
  sceneAssetIds: string[];
}

export function collectSceneAssetIds(scene: SceneData): string[] {
  const ids = new Set<string>();
  for (const element of Object.values(scene.elements)) {
    if ('assetId' in element) ids.add(element.assetId);
  }
  return [...ids];
}

export function referencedAssetIds({ assetId, sceneAssetIds }: AssetReferences): string[] {
  return [...new Set(assetId ? [assetId, ...sceneAssetIds] : sceneAssetIds)];
}

/** Files only the deleted documents use. A copied image can be shared with a remaining one. */
export function unusedAssetIds(deleted: AssetReferences[], remaining: AssetReferences[]): string[] {
  const stillUsed = new Set(remaining.flatMap(referencedAssetIds));
  return [...new Set(deleted.flatMap(referencedAssetIds))].filter((id) => !stillUsed.has(id));
}

/**
 * Deletes files after their documents are gone. The documents cannot come back at this point, so
 * a file that fails to delete is only wasted space and must not turn the deletion into an error.
 */
export async function discardAssets(assets: AssetStore, ids: string[]): Promise<void> {
  const results = await Promise.allSettled([...new Set(ids)].map((id) => assets.delete(id)));
  const failures = results.filter((result) => result.status === 'rejected');
  if (failures.length > 0) console.warn(`${failures.length} unused file(s) could not be deleted.`);
}
