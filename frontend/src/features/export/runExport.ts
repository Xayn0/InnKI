/**
 * The user's export actions: a PDF or pictures of one document. They report progress and errors in a
 * toast, so they never reject.
 */
import { safeFileName } from '@/features/archive';
import {
  sceneElements,
  type CanvasElement,
  type ElementId,
  type SceneData,
} from '@/features/canvas';
import type { AssetStore } from '@/services/persistence';
import { nextTask } from '@/shared/lib/nextTask';
import { canShareFiles, saveFile, shareFiles } from '@/shared/lib/shareFiles';
import { toast } from '@/shared/ui';
import { buildPdf } from './lib/buildPdf';
import { buildPictures } from './lib/buildPictures';
import { ExportError } from './lib/ExportError';
import type { Step } from './lib/step';

const TOAST_ID = 'export';

export interface ExportSource {
  title: string;
  /** What is saved or shown of the document. Proposals that wait for a decision are not in it. */
  scene: SceneData;
  /** Where its pictures and its PDF are. */
  assets: AssetStore;
}

interface Result {
  files: File[];
  /** What the user should know about them. */
  notes: string[];
}

/** Only one export runs at a time. A new one replaces the one before. */
let running: AbortController | null = null;

export function exportPdf({ title, scene, assets }: ExportSource): Promise<void> {
  return runExport(title, async (step) => {
    const { bytes, missing, hasExtraPages } = await buildPdf(scene, assets, step);
    const name = `${safeFileName(title)}.pdf`;
    return {
      files: [new File([new Uint8Array(bytes)], name, { type: 'application/pdf' })],
      notes: [
        ...(hasExtraPages ? ['Notes beside the pages are on extra pages at the end.'] : []),
        ...missingNotes(missing),
      ],
    };
  });
}

/** `selection` limits the picture to those elements. */
export function exportPicture(
  { title, scene, assets }: ExportSource,
  selection?: readonly ElementId[],
): Promise<void> {
  return runExport(title, async (step) => {
    const elements = picked(scene, selection);
    const { pictures, missing } = await buildPictures(elements, assets, step, { split: true });
    const base = safeFileName(title);
    const count = pictures.length;
    return {
      files: pictures.map((picture, index) => {
        const number = count > 1 ? ` ${index + 1}` : '';
        return new File([picture], `${base}${number}.png`, { type: 'image/png' });
      }),
      notes: [
        ...(count > 1 ? [`Too long for one picture, so there are ${count}.`] : []),
        ...missingNotes(missing),
      ],
    };
  });
}

/** One picture, scaled down if need be. Rejects, because the clipboard waits for it. */
export async function renderForClipboard(
  { scene, assets }: ExportSource,
  selection: readonly ElementId[],
): Promise<Blob> {
  const elements = picked(scene, selection);
  const { pictures } = await buildPictures(elements, assets, () => Promise.resolve(), {
    split: false,
  });
  // `buildPictures` rejects when there is nothing to draw.
  return pictures[0]!;
}

function picked(scene: SceneData, selection?: readonly ElementId[]): CanvasElement[] {
  const elements = sceneElements(scene);
  if (!selection) return elements;
  const chosen = new Set(selection);
  return elements.filter(({ id }) => chosen.has(id));
}

async function runExport(title: string, build: (step: Step) => Promise<Result>): Promise<void> {
  running?.abort();
  const controller = new AbortController();
  running = controller;
  const { signal } = controller;
  const report = (detail: string) =>
    toast.info(`Exporting “${title}”…${detail}`, {
      id: TOAST_ID,
      duration: Infinity,
      action: { label: 'Cancel', onClick: () => controller.abort() },
    });
  const step: Step = async (done, total) => {
    signal.throwIfAborted();
    if (total > 1) report(` ${done + 1} of ${total}`);
    // Lets the page draw and take input between two pages.
    await nextTask();
  };

  report('');
  try {
    const result = await build(step);
    signal.throwIfAborted();
    await deliver(title, result);
  } catch (error) {
    if (signal.aborted) return;
    console.error('Export failed', error);
    toast.error(`“${title}” could not be exported`, {
      id: TOAST_ID,
      description: error instanceof ExportError ? error.message : 'Please try again.',
    });
  }
}

async function deliver(title: string, result: Result): Promise<void> {
  // A share sheet opens only soon after a click. After a long export, the user is asked for one.
  if (canShareFiles(result.files) && navigator.userActivation?.isActive === false) {
    toast.success(`“${title}” is ready`, {
      id: TOAST_ID,
      description: result.notes.join(' ') || undefined,
      duration: Infinity,
      action: { label: 'Share', onClick: () => void hand(title, result) },
    });
    return;
  }
  await hand(title, result);
}

async function hand(title: string, { files, notes }: Result): Promise<void> {
  const shared = await shareFiles(files, title);
  if (shared === 'cancelled') return toast.dismiss(TOAST_ID);
  if (shared !== 'shared') for (const file of files) saveFile(file, file.name);
  const what = files.length === 1 ? `“${files[0]?.name}”` : `${files.length} pictures`;
  toast.success(`${shared === 'shared' ? 'Shared' : 'Saved'} ${what}`, {
    id: TOAST_ID,
    description: notes.join(' ') || undefined,
  });
}

function missingNotes(missing: number): string[] {
  return missing > 0 ? ['A picture could not be loaded and is missing.'] : [];
}
