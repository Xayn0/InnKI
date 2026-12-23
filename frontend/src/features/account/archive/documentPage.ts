/** A document as a web page of its own, which any browser shows without InnKI. */
import { renderSvg, type SceneData } from '@/features/canvas';
import type { DocumentContent, DocumentMeta, StoredChatMessage } from '@/services/persistence';
import { escapeHtml } from '@/shared/lib/escapeHtml';

const STYLES = `
  body { margin: 2rem auto; max-width: 75rem; padding: 0 1rem; font: 16px/1.5 system-ui, sans-serif; color: #1f1f1f; background: #fff; }
  svg { display: block; max-width: 100%; height: auto; margin: 1.5rem 0; }
  .typed { box-sizing: border-box; padding: 6px; white-space: pre-wrap; overflow-wrap: break-word; font-family: system-ui, sans-serif; }
  .message { max-width: 45rem; white-space: pre-wrap; }
`;

interface PageSources {
  /** Address of a file of the document, relative to the page. */
  fileAddress: (assetId: string) => string | null;
  /** Pictures of PDF pages, by the id of their element. */
  pageImages: ReadonlyMap<string, string>;
}

export function documentPage(
  { title, updatedAt, assetId }: DocumentMeta,
  { thread }: DocumentContent,
  scene: SceneData,
  { fileAddress, pageImages }: PageSources,
): string {
  const drawing = renderSvg(scene, (element) =>
    element.type === 'image' ? fileAddress(element.assetId) : (pageImages.get(element.id) ?? null),
  );
  const original = assetId === undefined ? null : fileAddress(assetId);
  const parts = [
    `<h1>${escapeHtml(title)}</h1>`,
    `<p>Last changed on ${updatedAt.slice(0, 10)}, downloaded from InnKI. Formulas are shown as LaTeX.</p>`,
    original && `<p><a href="${escapeHtml(original)}">The original PDF</a></p>`,
    drawing ?? '<p>Nothing is drawn or written here.</p>',
    thread.length > 0 &&
      `<h2>Conversations with the assistant</h2>\n${thread.map(message).join('\n')}`,
  ];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="script-src 'none'">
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
