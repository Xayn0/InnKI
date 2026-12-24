/**
 * Exporting a document from the workspace, as a PDF or a picture: an open one as it is on screen, any
 * other as it was saved. Also the entries that the menus of a document show for it.
 */
import { FileDown, ImageDown, type LucideIcon } from 'lucide-react';
import { getCanvas, readScene, type ElementId } from '@/features/canvas';
import { copyAsPicture, exportAsPdf, exportAsPicture, type ExportSource } from '@/features/export';
import { openForReading } from '@/services/persistence';
import { toast } from '@/shared/ui';
import { useSessionStore } from '../sessions/sessionStore';
import { useLibraryStore } from '../state/libraryStore';

export interface ExportEntry {
  label: string;
  icon: LucideIcon;
  run: () => void;
}

/** A selection is offered as a picture. A whole PDF is not, because it is many pages long. */
export function exportEntries(
  documentId: string,
  selection: readonly ElementId[] = [],
): ExportEntry[] {
  const hasSelection = selection.length > 0;
  const pdf = {
    label: 'Export as PDF',
    icon: FileDown,
    run: () => void exportDocumentAsPdf(documentId),
  };
  const picture = {
    label: hasSelection ? 'Export selection as picture' : 'Export as picture',
    icon: ImageDown,
    run: () => void exportDocumentAsPicture(documentId, hasSelection ? selection : undefined),
  };
  return hasSelection || isDraft(documentId) ? [pdf, picture] : [pdf];
}

export function exportDocumentAsPdf(documentId: string): Promise<void> {
  return exportDocument(documentId, exportAsPdf);
}

export function exportDocumentAsPicture(
  documentId: string,
  selection?: readonly ElementId[],
): Promise<void> {
  return exportDocument(documentId, (source) => exportAsPicture(source, selection));
}

export function isDraft(documentId: string): boolean {
  return findDocument(documentId)?.kind === 'draft';
}

/** Call it directly from a click, see `copyAsPicture`. */
export function copySelectionAsPicture(documentId: string): void {
  const source = openSource(documentId);
  const selection = getCanvas(documentId)?.getSelection() ?? [];
  if (source && selection.length > 0) void copyAsPicture(source, selection);
}

async function exportDocument(
  documentId: string,
  run: (source: ExportSource) => Promise<void>,
): Promise<void> {
  const title = titleOf(documentId);
  try {
    await run(openSource(documentId) ?? (await savedSource(documentId, title)));
  } catch (error) {
    console.error('Export failed', error);
    toast.error(`“${title}” could not be exported`, {
      description: 'Check your connection and try again.',
    });
  }
}

/** Null when the document is not open. */
function openSource(documentId: string): ExportSource | null {
  const entry = useSessionStore.getState().entries[documentId];
  if (entry?.status !== 'ready') return null;
  const { session } = entry;
  return {
    title: titleOf(documentId),
    scene: readScene(session.getContent().scene),
    assets: session.repositories.assets,
  };
}

async function savedSource(documentId: string, title: string): Promise<ExportSource> {
  const { workspace, assets } = openForReading();
  const { scene } = await workspace.loadContent(documentId);
  return { title, scene: readScene(scene), assets };
}

function titleOf(documentId: string): string {
  return findDocument(documentId)?.title ?? 'Untitled';
}

function findDocument(documentId: string) {
  return useLibraryStore.getState().documents.find(({ id }) => id === documentId);
}
