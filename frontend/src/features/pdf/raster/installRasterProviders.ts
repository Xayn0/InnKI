import { registerRasterProvider } from '@/features/canvas';
import type { AssetStore } from '@/services/persistence/types';
import { assertNever } from '@/shared/lib/assert';
import { connectPdfDocuments } from '../document/sharedDocuments';
import { createRasterProvider } from './createRasterProvider';
import { renderImage, renderPdfPage } from './renderSources';

export function installRasterProviders(getAssets: () => AssetStore): void {
  const documents = connectPdfDocuments(getAssets);
  const provider = createRasterProvider({
    async renderWhole(element, width, signal) {
      switch (element.type) {
        case 'pdf-page':
          return documents.withPage(element.assetId, element.pageNumber, (page) =>
            renderPdfPage(page, { width }, signal),
          );
        case 'image':
          return renderImage(await getAssets().get(element.assetId), width);
        default:
          return assertNever(element);
      }
    },
    renderTile({ assetId, pageNumber, width }, { scale, region }, signal) {
      return documents.withPage(assetId, pageNumber, (page) =>
        renderPdfPage(page, { width: width * scale, region }, signal),
      );
    },
  });
  registerRasterProvider('pdf-page', provider);
  registerRasterProvider('image', provider);
  window.addEventListener('online', () => provider.retryFailed());
}
