/**
 * Formats a plain-English summary after importing from OneNote, naming everything that was skipped
 * or could not be taken over.
 */
import type { ImportSummary } from './types';

export interface FormattedSummary {
  tone: 'success' | 'info' | 'error';
  title: string;
  description?: string;
}

export function formatImportSummary(summary: ImportSummary): FormattedSummary {
  const notes = collectNotes(summary);
  const description = notes.length > 0 ? notes.join(' ') : undefined;

  if (summary.cancelled) {
    const title =
      summary.importedPages > 0
        ? `Import cancelled after ${plural(summary.importedPages, 'page')}.`
        : 'Import cancelled.';
    return { tone: 'info', title, description };
  }

  if (summary.importedPages === 0) {
    if (summary.skippedEncryptedSections > 0) {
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

  const title = `Imported ${plural(summary.importedPages, 'page')}.`;
  return {
    tone: notes.length > 0 ? 'info' : 'success',
    title,
    description,
  };
}

function collectNotes(s: ImportSummary): string[] {
  const notes: string[] = [];

  const leftOut: string[] = [];
  if (s.skippedAudio > 0) leftOut.push(plural(s.skippedAudio, 'audio recording'));
  if (s.skippedVideo > 0) leftOut.push(plural(s.skippedVideo, 'video'));
  if (s.skippedAttachments > 0) leftOut.push(plural(s.skippedAttachments, 'file attachment'));
  if (s.skippedImages > 0) leftOut.push(plural(s.skippedImages, 'unreadable picture'));
  if (s.skippedOther > 0) leftOut.push(plural(s.skippedOther, 'unsupported item'));
  if (leftOut.length > 0) {
    const verb = leftOut.length === 1 && leftOut[0]!.startsWith('1 ') ? 'was' : 'were';
    notes.push(`${joinList(leftOut)} ${verb} left out.`);
  }

  if (s.skippedEncryptedSections > 0) {
    notes.push(
      `${plural(s.skippedEncryptedSections, 'password-protected section')} could not be read (unlock in OneNote first).`,
    );
  }
  if (s.skippedDamagedSections > 0) {
    notes.push(`${plural(s.skippedDamagedSections, 'damaged section')} could not be read.`);
  }
  if (s.skippedDamagedPages > 0) {
    notes.push(`${plural(s.skippedDamagedPages, 'damaged page')} could not be read.`);
  }
  if (s.skippedTooLargePages > 0) {
    const verb = s.skippedTooLargePages === 1 ? 'was' : 'were';
    notes.push(
      `${plural(s.skippedTooLargePages, 'page')} ${verb} too large for a draft and skipped.`,
    );
  }
  if (s.truncatedStrokesPages > 0) {
    notes.push(
      `${plural(s.truncatedStrokesPages, 'very dense page')} had extra ink strokes trimmed.`,
    );
  }
  if (s.truncatedSections > 0 || s.truncatedPages > 0) {
    const parts: string[] = [];
    if (s.truncatedSections > 0) parts.push(plural(s.truncatedSections, 'extra section'));
    if (s.truncatedPages > 0) parts.push(plural(s.truncatedPages, 'extra page'));
    notes.push(`This notebook is very large; ${joinList(parts)} were skipped.`);
  }

  return notes;
}

function plural(count: number, singular: string): string {
  return count === 1 ? `1 ${singular}` : `${count} ${singular}s`;
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items.at(-1)}`;
}
