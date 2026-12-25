/** Creates the drafts that the assistant proposes, next to the document it was asked about. */
import type { DocumentOrigin, NewDocument } from '@/features/ai';
import { BLOCK_WIDTHS, sizeBlock } from '@/features/blocks';
import { useToolStore } from '@/features/canvas';
import type { BlockData } from '@/features/canvas/model/types';
import { writeByHand } from '@/features/handwriting';
import { toast } from '@/shared/ui';
import { layoutSections, type MeasuredSection } from '../lib/layoutSections';
import { folderPath } from '../model/library';
import { useLibraryStore } from '../state/libraryStore';
import { openInEditor } from '../state/navigation';
import { addDraft } from './libraryActions';

/** Matches USUAL_LETTER in features/ai/proposals/handwritingNear.ts. */
const DEFAULT_LETTER_HEIGHT = 22;

/** Resolves to false when it failed, which the user has then been told. */
export async function createProposedDraft(
  { style, title, sections }: NewDocument,
  { documentId, isAutomatic }: DocumentOrigin,
): Promise<boolean> {
  const { documents } = useLibraryStore.getState();
  const folderId = documents.find(({ id }) => id === documentId)?.folderId ?? null;
  const draft = await addDraft(title, folderId, async () => {
    // One after the other, because each is rendered to find out its size.
    const measured: MeasuredSection[] = [];
    for (const section of sections) measured.push(await measureSection(section, style));
    return layoutSections(measured);
  });
  if (!draft) return false;

  if (isAutomatic) {
    toast.success(`Created “${draft.title}”`, {
      description: `You find it in ${describeFolder(folderId)}.`,
      action: { label: 'Open', onClick: () => openInEditor(draft.id) },
    });
  } else {
    openInEditor(draft.id);
  }
  return true;
}

async function measureSection(
  { title, markdown }: NewDocument['sections'][number],
  style: NewDocument['style'],
): Promise<MeasuredSection> {
  const data: BlockData = { kind: 'markdown', markdown, title };
  // On a phone, the usual width would have to be zoomed out to fit on the screen.
  const isNarrow = window.innerWidth < BLOCK_WIDTHS.medium;
  const hint = isNarrow ? 'narrow' : 'medium';
  if (style === 'handwriting') {
    const pen = useToolStore.getState().styles.pen;
    const { strokes, size } = await writeByHand(
      data,
      { ...pen, letterHeight: DEFAULT_LETTER_HEIGHT },
      BLOCK_WIDTHS[hint],
    );
    if (strokes.length > 0) return { kind: 'strokes', strokes, size };
  }
  return { kind: 'block', data, size: await sizeBlock(data, hint) };
}

function describeFolder(folderId: string | null): string {
  // Without the notebook, which is open.
  const path = folderPath(useLibraryStore.getState().folders, folderId).slice(1);
  return path.length > 0 ? `the folder “${path.join(' / ')}”` : 'the sidebar';
}
