import { describe, expect, it } from 'vitest';
import { addSummaries, emptySummary, formatImportSummary } from './summary';

describe('formatImportSummary', () => {
  it('formats a clean import as success', () => {
    const summary = { ...emptySummary(), importedPages: 12 };
    expect(formatImportSummary(summary)).toEqual({
      tone: 'success',
      title: 'Imported 12 pages.',
      description: undefined,
    });
  });

  it('lists left-out audio recordings in plain words', () => {
    const summary = { ...emptySummary(), importedPages: 12, skippedAudio: 2 };
    expect(formatImportSummary(summary)).toEqual({
      tone: 'info',
      title: 'Imported 12 pages.',
      description: '2 audio recordings were left out.',
    });
  });

  it('reports encrypted-only failure with unlock advice', () => {
    const summary = { ...emptySummary(), skippedEncryptedSections: 1 };
    const result = formatImportSummary(summary);
    expect(result.tone).toBe('error');
    expect(result.title).toContain('password-protected');
    expect(result.description).toContain('Unlock');
  });

  it('reports partial import with oversized pages, damaged sections, and cancellation', () => {
    const summary = {
      ...emptySummary(),
      importedPages: 3,
      skippedTooLargePages: 1,
      skippedDamagedSections: 1,
      skippedAudio: 1,
      skippedAttachments: 2,
    };
    const result = formatImportSummary(summary);
    expect(result.tone).toBe('info');
    expect(result.title).toBe('Imported 3 pages.');
    expect(result.description).toContain('1 audio recording and 2 file attachments were left out.');
    expect(result.description).toContain('1 damaged section could not be read.');
    expect(result.description).toContain('1 page was too large for a draft and skipped.');
  });

  it('says why pages are missing that could be read', () => {
    const summary = { ...emptySummary(), importedPages: 2, unsavedPages: 1, truncatedPages: 1 };
    expect(formatImportSummary(summary).description).toBe(
      '1 page could not be saved. Check your connection and try again. ' +
        'This notebook is very large; 1 extra page was skipped.',
    );
  });

  it('formats cancelled imports clearly', () => {
    expect(formatImportSummary({ ...emptySummary(), cancelled: true }).title).toBe(
      'Import cancelled.',
    );
    expect(
      formatImportSummary({ ...emptySummary(), importedPages: 4, cancelled: true }).title,
    ).toBe('Import cancelled after 4 pages.');
  });
});

it('adds up the summaries of several files', () => {
  const first = { ...emptySummary(), importedPages: 2, expandedFolderIds: ['a', 'b', 'c'] };
  const second = {
    ...emptySummary(),
    importedPages: 1,
    skippedVideo: 4,
    firstDocumentId: 'page',
    expandedFolderIds: ['d', 'e', 'f'],
    cancelled: true,
  };
  expect(addSummaries(first, second)).toEqual({
    ...emptySummary(),
    importedPages: 3,
    skippedVideo: 4,
    firstDocumentId: 'page',
    expandedFolderIds: ['a', 'b', 'c', 'd', 'e'],
    cancelled: true,
  });
});
