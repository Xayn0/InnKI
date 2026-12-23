import { pickFiles } from '@/shared/lib/pickFiles';

/** Opens the system's file picker for PDFs. Call it directly from a click or key press. */
export function pickPdfFiles(onPick: (files: File[]) => void): void {
  pickFiles({ accept: 'application/pdf,.pdf', multiple: true }, onPick);
}
