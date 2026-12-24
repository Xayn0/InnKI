/**
 * A document as plain Markdown, for people and AI agents: what it is, then every region with its place,
 * author and text, and the conversations with the assistant. Pure.
 */
import { occupiedAreas, rectUnion, sceneElements, type Rect } from '@/features/canvas';
import type { DocumentContent, DocumentMeta, StoredChatMessage } from '@/services/persistence';
import { findDocumentRegions, type DocumentRegion } from './documentRegions';
import { APP_VERSION } from './format';

export interface PictureLink {
  /** Relative to the document. */
  path: string;
  /** The same part with the content of the AI highlighted, if there is any. */
  aiPath?: string;
  bounds: Rect;
}

export interface MarkdownSources {
  exportedAt: string;
  pictures: readonly PictureLink[];
  /** Address of a file relative to the document, or null if it is missing. */
  fileAddress: (assetId: string) => string | null;
}

export function documentMarkdown(
  document: DocumentMeta,
  content: DocumentContent,
  { exportedAt, pictures, fileAddress }: MarkdownSources,
): string {
  const { scene, camera, thread } = content;
  const originalPdf = document.assetId === undefined ? null : fileAddress(document.assetId);
  const regions = findDocumentRegions(scene).flatMap((region, index) => [
    ...describeRegion(region, index + 1, fileAddress),
    '',
  ]);
  const lines = [
    `# ${document.title}`,
    '',
    `- Kind: ${describeKind(document)}`,
    `- Paper: ${scene.paper}`,
    `- Size: ${describeSize(rectUnion(sceneElements(scene).flatMap(occupiedAreas)))}`,
    `- Camera: ${describeCamera(camera)}`,
    `- Last changed: ${document.updatedAt}`,
    `- Exported: ${exportedAt} (InnKI ${APP_VERSION})`,
    ...(originalPdf ? [`- Original PDF: ${link(originalPdf)}`] : []),
    ...listPictures(pictures),
    '',
    '## Regions',
    '',
    ...(regions.length > 0 ? regions : ['Nothing is drawn or written here.', '']),
    ...describeConversations(thread),
  ];
  return `${lines.join('\n').trimEnd()}\n`;
}

function describeKind({ kind, pageCount }: DocumentMeta): string {
  if (kind !== 'pdf' || !pageCount) return kind;
  return `pdf (${pageCount} ${pageCount === 1 ? 'page' : 'pages'})`;
}

function describeSize(bounds: Rect | null): string {
  if (!bounds) return 'empty';
  const { x, y, width, height } = bounds;
  return `${round(width)} × ${round(height)} canvas units (x: ${round(x)}, y: ${round(y)})`;
}

function describeCamera(camera: DocumentContent['camera']): string {
  if (!camera) return 'default (fit content)';
  const zoom = Math.round(camera.zoom * 100) / 100;
  return `x: ${round(camera.x)}, y: ${round(camera.y)}, zoom: ${zoom}`;
}

function describePlace({ x, y, width, height }: Rect): string {
  return `x: ${round(x)}, y: ${round(y)}, ${round(width)} × ${round(height)} canvas units`;
}

function listPictures(pictures: readonly PictureLink[]): string[] {
  if (pictures.length === 0) return [];
  const items = pictures.map(({ path, aiPath, bounds }, index) => {
    const label = pictures.length === 1 ? 'Canvas' : `Part ${index + 1}`;
    const highlighted = aiPath ? `, [AI highlighted](${aiPath})` : '';
    return `  - ${label} (${describePlace(bounds)}): [normal](${path})${highlighted}`;
  });
  return ['- Pictures:', ...items];
}

function describeRegion(
  { kind, author, bounds, title, text, assetId }: DocumentRegion,
  number: number,
  fileAddress: MarkdownSources['fileAddress'],
): string[] {
  const address = assetId === undefined ? null : fileAddress(assetId);
  return [
    `### ${number}. ${kind}`,
    `- Author: ${author}`,
    `- Place: ${describePlace(bounds)}`,
    ...(title ? [`- Title: ${title}`] : []),
    ...(address ? [`- File: ${link(address)}`] : []),
    ...(text ? ['', quote(text)] : []),
  ];
}

function describeConversations(thread: readonly StoredChatMessage[]): string[] {
  const conversations = [...new Set(thread.map(({ threadId }) => threadId))].map((id) =>
    thread.filter(({ threadId }) => threadId === id),
  );
  if (conversations.length === 0) return [];
  if (conversations.length === 1)
    return ['## Conversation', '', ...thread.flatMap(describeMessage)];
  return [
    '## Conversations',
    '',
    ...conversations.flatMap((messages, index) => [
      `### Conversation ${index + 1}`,
      '',
      ...messages.flatMap(describeMessage),
    ]),
  ];
}

function describeMessage({ role, createdAt, text }: StoredChatMessage): string[] {
  const speaker = role === 'user' ? 'User' : 'Assistant';
  return [`**${speaker}** (${createdAt}):`, '', quote(text), ''];
}

function quote(text: string): string {
  const lines = text.split('\n').map((line) => (line === '' ? '>' : `> ${line}`));
  return lines.join('\n');
}

function link(address: string): string {
  return `[${address}](${address})`;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
