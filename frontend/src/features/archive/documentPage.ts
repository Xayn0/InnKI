/** A document as a web page of its own, which any browser shows without InnKI. */
import { renderSvg } from '@/features/canvas';
import type { DocumentContent, DocumentMeta, StoredChatMessage } from '@/services/persistence';
import { escapeHtml } from '@/shared/lib/escapeHtml';
import type { PictureLink } from './documentMarkdown';
import { APP_VERSION } from './format';

const STYLES = `
  body { margin: 2rem auto; max-width: 75rem; padding: 0 1rem; font: 16px/1.5 system-ui, sans-serif; color: #1f1f1f; background: #fff; }
  svg { display: block; max-width: 100%; height: auto; margin: 1.5rem 0; }
  .meta { color: #57534e; font-size: 0.9rem; }
  .typed { box-sizing: border-box; padding: 6px; white-space: pre-wrap; overflow-wrap: break-word; font-family: system-ui, sans-serif; }
  .message { max-width: 45rem; white-space: pre-wrap; }
`;

/** The archive that the page is in. */
export interface PageArchive {
  exportedAt: string;
  /** Addresses of the other versions of the document, relative to the page. */
  markdownPath: string;
  pictures: readonly PictureLink[];
}

interface PageSources {
  /** Address of a file of the document, relative to the page, or null if it is missing. */
  fileAddress: (assetId: string) => string | null;
  /** Pictures of PDF pages, by the id of their element. */
  pageImages: ReadonlyMap<string, string>;
  /** Missing if the page is not part of one. */
  archive?: PageArchive;
}

export function documentPage(
  document: DocumentMeta,
  { scene, camera, thread }: DocumentContent,
  { fileAddress, pageImages, archive }: PageSources,
): string {
  const drawing = renderSvg(scene, (element) =>
    element.type === 'image' ? fileAddress(element.assetId) : (pageImages.get(element.id) ?? null),
  );
  const originalPdf = document.assetId === undefined ? null : fileAddress(document.assetId);
  const links = [
    ...(originalPdf ? [link(originalPdf, 'Original PDF')] : []),
    ...(archive ? linkOtherVersions(archive) : []),
  ];
  const parts = [
    `<h1>${escapeHtml(document.title)}</h1>`,
    `<p class="meta">${escapeHtml(describe(document, camera, archive))}</p>`,
    links.length > 0 && `<p>${links.join(' · ')}</p>`,
    drawing ?? '<p>Nothing is drawn or written here.</p>',
    thread.length > 0 &&
      `<h2>Conversations with the assistant</h2>\n${thread.map(paintMessage).join('\n')}`,
  ];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:">
<meta name="viewport" content="width=device-width">
<title>${escapeHtml(document.title)}</title>
<style>${STYLES}</style>
</head>
<body>
${parts.filter(Boolean).join('\n')}
</body>
</html>
`;
}

function describe(
  { updatedAt }: DocumentMeta,
  camera: DocumentContent['camera'],
  archive: PageArchive | undefined,
): string {
  const origin = archive
    ? `exported from InnKI ${APP_VERSION}, on ${toDate(archive.exportedAt)}`
    : 'downloaded from InnKI';
  const view = camera
    ? ` Camera: x=${round(camera.x, 10)}, y=${round(camera.y, 10)}, zoom=${round(camera.zoom, 100)}.`
    : '';
  return `Last changed on ${toDate(updatedAt)}, ${origin}. Formulas are shown as LaTeX.${view}`;
}

function linkOtherVersions({ markdownPath, pictures }: PageArchive): string[] {
  const pictureLinks = pictures.flatMap(({ path, aiPath }, index) => {
    const label = pictures.length === 1 ? 'PNG picture' : `PNG part ${index + 1}`;
    return [link(path, label), ...(aiPath ? [link(aiPath, `${label} (AI highlighted)`)] : [])];
  });
  return [link(markdownPath, 'Plain text (.md)'), ...pictureLinks];
}

function link(address: string, label: string): string {
  return `<a href="${escapeHtml(address)}">${label}</a>`;
}

function paintMessage({ role, text }: StoredChatMessage): string {
  const speaker = role === 'user' ? 'You' : 'Assistant';
  return `<p class="message"><b>${speaker}:</b> ${escapeHtml(text)}</p>`;
}

function toDate(timestamp: string): string {
  return timestamp.slice(0, 'YYYY-MM-DD'.length);
}

/** `steps` is 10 for one decimal, 100 for two. */
function round(value: number, steps: number): number {
  return Math.round(value * steps) / steps;
}
