/**
 * Public API of the export feature: a document as a PDF or as a picture. See ARCHITECTURE.md §3.10.
 * The code and the PDF library are loaded when something is exported for the first time.
 */
import type { ElementId } from '@/features/canvas';
import { toast } from '@/shared/ui';
import type { ExportSource } from './runExport';

export type { ExportSource };

export async function exportAsPdf(source: ExportSource): Promise<void> {
  const { exportPdf } = await import('./runExport');
  return exportPdf(source);
}

export async function exportAsPicture(
  source: ExportSource,
  selection?: readonly ElementId[],
): Promise<void> {
  const { exportPicture } = await import('./runExport');
  return exportPicture(source, selection);
}

export function canCopyPicture(): boolean {
  return typeof ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function';
}

/** Call it directly from a click: Safari lets the clipboard be written only then. */
export async function copyAsPicture(
  source: ExportSource,
  selection: readonly ElementId[],
): Promise<void> {
  const picture = import('./runExport').then(({ renderForClipboard }) =>
    renderForClipboard(source, selection),
  );
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture })]);
    toast.success('Copied as a picture');
  } catch (error) {
    console.error('Copying a picture failed', error);
    toast.error('The picture could not be copied', {
      description: 'Use “Export as picture” instead.',
    });
  }
}
