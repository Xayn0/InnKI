/** Counts what an import has done and left out, and says it in plain English. */

const NO_COUNTS = {
  importedPages: 0,
  skippedAudio: 0,
  skippedVideo: 0,
  skippedAttachments: 0,
  skippedImages: 0,
  skippedOther: 0,
  skippedEncryptedSections: 0,
  skippedDamagedSections: 0,
  skippedDamagedPages: 0,
  skippedTooLargePages: 0,
  /** Read, but not stored. */
  unsavedPages: 0,
  truncatedSections: 0,
  truncatedPages: 0,
  truncatedStrokesPages: 0,
};
type ImportCounts = typeof NO_COUNTS;

/** Enough to see the notebook, its section and the imported drafts at once. */
const MAX_EXPANDED_FOLDERS = 5;

export interface ImportSummary extends ImportCounts {
  /** The draft to open after the import. */
  firstDocumentId: string | null;
  /** The first new folders, to be shown open in the explorer. */
  expandedFolderIds: string[];
  cancelled: boolean;
}

export function emptySummary(): ImportSummary {
  return { ...NO_COUNTS, firstDocumentId: null, expandedFolderIds: [], cancelled: false };
}

/** One summary for two files. */
export function addSummaries(a: ImportSummary, b: ImportSummary): ImportSummary {
  const sum: ImportSummary = {
    ...a,
    firstDocumentId: a.firstDocumentId ?? b.firstDocumentId,
    expandedFolderIds: [...a.expandedFolderIds, ...b.expandedFolderIds].slice(
      0,
      MAX_EXPANDED_FOLDERS,
    ),
    cancelled: a.cancelled || b.cancelled,
  };
  for (const count of Object.keys(NO_COUNTS) as Array<keyof ImportCounts>) sum[count] += b[count];
  return sum;
}

export interface FormattedSummary {
  tone: 'success' | 'info' | 'error';
  title: string;
  description?: string;
}

export function formatImportSummary(summary: ImportSummary): FormattedSummary {
  const { importedPages, skippedEncryptedSections, cancelled } = summary;
  const description = describeProblems(summary).join(' ') || undefined;
  if (cancelled) {
    const after = importedPages > 0 ? ` after ${plural(importedPages, 'page')}` : '';
    return { tone: 'info', title: `Import cancelled${after}.`, description };
  }
  if (importedPages > 0) {
    const title = `Imported ${plural(importedPages, 'page')}.`;
    return { tone: description ? 'info' : 'success', title, description };
  }
  if (skippedEncryptedSections > 0) {
    return {
      tone: 'error',
      title: 'Could not import password-protected section',
      description:
        'Unlock password-protected sections in OneNote before exporting, then try again.',
    };
  }
  return {
    tone: 'error',
    title: 'No pages could be imported',
    description:
      description ??
      'This file contained no readable OneNote pages. Export a .one, .onepkg, or OneNote web .zip file.',
  };
}

type Count = [count: number, singular: string];

function describeProblems(summary: ImportSummary): string[] {
  const leftOut: Count[] = [
    [summary.skippedAudio, 'audio recording'],
    [summary.skippedVideo, 'video'],
    [summary.skippedAttachments, 'file attachment'],
    [summary.skippedImages, 'unreadable picture'],
    [summary.skippedOther, 'unsupported item'],
  ];
  const beyondLimits: Count[] = [
    [summary.truncatedSections, 'extra section'],
    [summary.truncatedPages, 'extra page'],
  ];
  return [
    describe(leftOut, (items, were) => `${items} ${were} left out.`),
    describe(
      [[summary.skippedEncryptedSections, 'password-protected section']],
      (sections) => `${sections} could not be read (unlock in OneNote first).`,
    ),
    describe(
      [[summary.skippedDamagedSections, 'damaged section']],
      (sections) => `${sections} could not be read.`,
    ),
    describe(
      [[summary.skippedDamagedPages, 'damaged page']],
      (pages) => `${pages} could not be read.`,
    ),
    describe(
      [[summary.unsavedPages, 'page']],
      (pages) => `${pages} could not be saved. Check your connection and try again.`,
    ),
    describe(
      [[summary.skippedTooLargePages, 'page']],
      (pages, were) => `${pages} ${were} too large for a draft and skipped.`,
    ),
    describe(
      [[summary.truncatedStrokesPages, 'very dense page']],
      (pages) => `${pages} had extra ink strokes trimmed.`,
    ),
    describe(
      beyondLimits,
      (items, were) => `This notebook is very large; ${items} ${were} skipped.`,
    ),
  ].filter((sentence) => sentence !== null);
}

/** Builds a sentence about "1 video and 2 audio recordings", or nothing if there are none. */
function describe(
  counts: Count[],
  toSentence: (items: string, were: 'was' | 'were') => string,
): string | null {
  const present = counts.filter(([count]) => count > 0);
  if (present.length === 0) return null;
  const items = present.map(([count, singular]) => plural(count, singular));
  const total = present.reduce((sum, [count]) => sum + count, 0);
  return toSentence(listFormat.format(items), total === 1 ? 'was' : 'were');
}

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' });

function plural(count: number, singular: string): string {
  return count === 1 ? `1 ${singular}` : `${count} ${singular}s`;
}
