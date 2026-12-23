/** A document as a web page of its own, which any browser shows without InnKI. */
import { renderSvg, type SceneData } from '@/features/canvas';
import type { DocumentContent, DocumentMeta, StoredChatMessage } from '@/services/persistence';
import { escapeHtml } from '@/shared/lib/escapeHtml';
import type { PictureLink } from './documentMarkdown';

const STYLES = `
  body { margin: 2rem auto; max-width: 75rem; padding: 0 1rem; font: 16px/1.5 system-ui, sans-serif; color: #1f1f1f; background: #fff; }
  svg { display: block; max-width: 100%; height: auto; margin: 1.5rem 0; }
  .meta { color: #57534e; font-size: 0.9rem; }
  .typed { box-sizing: border-box; padding: 6px; white-space: pre-wrap; overflow-wrap: break-word; font-family: system-ui, sans-serif; }
  .message { max-width: 45rem; white-space: pre-wrap; }
`;

interface PageSources {
  /** Address of a file of the document, relative to the page. */
  fileAddress: (assetId: string) => string | null;
  /** Pictures of PDF pages, by the id of their element. */
  pageImages: ReadonlyMap<string, string>;
  /** Relative link to the companion Markdown file, when present. */
  markdownPath?: string;
  /** Relative links to exported PNG pictures, when present. */
  pictures?: readonly PictureLink[];
  appVersion?: string;
  exportedAt?: string;
}

export function documentPage(
  { title, updatedAt, assetId }: DocumentMeta,
  { camera, thread }: DocumentContent,
  scene: SceneData,
  { fileAddress, pageImages, markdownPath, pictures = [], appVersion, exportedAt }: PageSources,
): string {
  const drawing = renderSvg(scene, (element) =>
    element.type === 'image' ? fileAddress(element.assetId) : (pageImages.get(element.id) ?? null),
  );
  const original = assetId === undefined ? null : fileAddress(assetId);
  const summaryParts = [
    `Last changed on ${updatedAt.slice(0, 10)}`,
    appVersion ? `exported from InnKI ${appVersion}` : 'downloaded from InnKI',
    exportedAt && `on ${exportedAt.slice(0, 10)}`,
  ].filter(Boolean);
  const cameraText = camera
    ? ` Camera: x=${round(camera.x)}, y=${round(camera.y)}, zoom=${Math.round(camera.zoom * 100) / 100}.`
    : '';
  const links = [
    original && `<a href="${escapeHtml(original)}">Original PDF</a>`,
    markdownPath && `<a href="${escapeHtml(markdownPath)}">Plain text (.md)</a>`,
    ...pictures.flatMap((picture, index) => {
      const label = pictures.length === 1 ? 'PNG picture' : `PNG part ${index + 1}`;
      const items = [`<a href="${escapeHtml(picture.path)}">${label}</a>`];
      if (picture.aiPath) {
        items.push(`<a href="${escapeHtml(picture.aiPath)}">${label} (AI highlighted)</a>`);
      }
      return items;
    }),
  ].filter(Boolean);

  const parts = [
    `<h1>${escapeHtml(title)}</h1>`,
    `<p class="meta">${escapeHtml(summaryParts.join(', '))}. Formulas are shown as LaTeX.${escapeHtml(cameraText)}</p>`,
    links.length > 0 && `<p>${links.join(' · ')}</p>`,
    drawing ?? '<p>Nothing is drawn or written here.</p>',
    thread.length > 0 &&
      `<h2>Conversations with the assistant</h2>\n${thread.map(message).join('\n')}`,
  ];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:">
<meta name="viewport" content="width=device-width">
<title>${escapeHtml(title)}</title>
<style>${STYLES}</style>
</head>
<body>
${parts.filter(Boolean).join('\n')}
</body>
</html>
`;
}

function message({ role, text }: StoredChatMessage): string {
  const speaker = role === 'user' ? 'You' : 'Assistant';
  return `<p class="message"><b>${speaker}:</b> ${escapeHtml(text)}</p>`;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
