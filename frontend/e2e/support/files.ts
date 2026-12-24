/** Files that go into the app and come out of it. */
import { readFile } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import type { Point } from './input.ts';

export interface TestFile {
  name: string;
  type?: string;
  bytes: Uint8Array;
}

/** Drops a file from another program, at a certain place if that matters. */
export async function dropFile(
  page: Page,
  target: Locator,
  { name, type = '', bytes }: TestFile,
  at?: Point,
): Promise<void> {
  const base64 = Buffer.from(bytes).toString('base64');
  const dataTransfer = await page.evaluateHandle(
    (file) => {
      const data = Uint8Array.from(atob(file.base64), (character) => character.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([data], file.name, { type: file.type }));
      return transfer;
    },
    { base64, name, type },
  );
  const event = { dataTransfer, ...(at && { clientX: at.x, clientY: at.y }) };
  await target.dispatchEvent('dragover', event);
  await target.dispatchEvent('drop', event);
}

/** The file that the app downloads because of `action`. */
export async function downloadedFile(
  page: Page,
  action: () => Promise<void>,
): Promise<{ name: string; bytes: Uint8Array }> {
  const downloading = page.waitForEvent('download');
  await action();
  const download = await downloading;
  return {
    // WebKit for Linux writes spaces in names of downloads as underscores.
    name: download.suggestedFilename().replaceAll('_', ' '),
    bytes: new Uint8Array(await readFile(await download.path())),
  };
}
