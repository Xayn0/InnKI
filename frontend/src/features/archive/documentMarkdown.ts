/**
 * Turns a document into plain Markdown (`<title>.md`) for people and AI agents.
 *
 * Lists the document kind, size, camera, app version and date, then every region in reading order
 * with canvas coordinates, author (user or AI), kind and text (handwriting has no text, so it is
 * listed with its place), followed by the conversations with the assistant. Pure.
 */
import { blockSource } from '@/features/blocks';
import {
  clusterStrokes,
  inReadingOrder,
  occupiedAreas,
  rectUnion,
  sceneElements,
  type Author,
  type CanvasElement,
  type Rect,
  type SceneData,
  type StrokeElement,
} from '@/features/canvas';
import type { DocumentContent, DocumentMeta, StoredChatMessage } from '@/services/persistence';
import { assertNever } from '@/shared/lib/assert';

export interface DocumentRegion {
  kind: string;
  author: Author;
  bounds: Rect;
  title?: string;
  text?: string;
  fileLink?: string;
}

export interface PictureLink {
  /** Relative path from the Markdown file to the PNG picture. */
  path: string;
  /** Relative path to the AI-highlighted PNG, when AI content appears in this part. */
  aiPath?: string;
  bounds: Rect;
}

export interface MarkdownSources {
  appVersion: string;
  exportedAt: string;
  fileAddress: (assetId: string) => string | null;
  pictures: readonly PictureLink[];
}

/**
 * Finds every region of a scene in reading order. Strokes are partitioned by author first so user
 * handwriting and AI handwriting never merge into one ambiguous region.
 */
export function findDocumentRegions(
  scene: SceneData,
  fileAddress: (assetId: string) => string | null = () => null,
): DocumentRegion[] {
  const elements = sceneElements(scene);
  const strokes = elements.filter((element): element is StrokeElement => element.type === 'stroke');
  const writing = (['user', 'ai'] as const).flatMap((author) =>
    handwritingRegions(
      strokes.filter((stroke) => stroke.author === author),
      author,
    ),
  );
  const others = elements.flatMap((element) =>
    element.type === 'stroke' ? [] : [elementRegion(element, fileAddress)],
  );
  return inReadingOrder([...writing, ...others]);
}

export function documentMarkdown(
  document: DocumentMeta,
  content: DocumentContent,
  scene: SceneData,
  sources: MarkdownSources,
): string {
  const elements = sceneElements(scene);
  const contentBounds = rectUnion(elements.flatMap(occupiedAreas));
  const regions = findDocumentRegions(scene, sources.fileAddress);
  const originalPdf = document.assetId === undefined ? null : sources.fileAddress(document.assetId);

  const lines: string[] = [
    `# ${document.title}`,
    '',
    `- Kind: ${formatKind(document)}`,
    `- Paper: ${scene.paper}`,
    `- Size: ${formatSize(contentBounds)}`,
    `- Camera: ${formatCamera(content.camera)}`,
    `- Last changed: ${document.updatedAt}`,
    `- Exported: ${sources.exportedAt} (InnKI ${sources.appVersion})`,
  ];
  if (originalPdf) lines.push(`- Original PDF: [${originalPdf}](${originalPdf})`);
  if (sources.pictures.length > 0) {
    lines.push('- Pictures:');
    sources.pictures.forEach((picture, index) => {
      const label = sources.pictures.length === 1 ? 'Canvas' : `Part ${index + 1}`;
      const area = formatRect(picture.bounds);
      const aiPart = picture.aiPath ? `, [AI highlighted](${picture.aiPath})` : '';
      lines.push(`  - ${label} (${area}): [normal](${picture.path})${aiPart}`);
    });
  }

  lines.push('', '## Regions', '');
  if (regions.length === 0) {
    lines.push('Nothing is drawn or written here.');
  } else {
    regions.forEach((region, index) => {
      lines.push(...formatRegion(region, index + 1), '');
    });
  }

  if (content.thread.length > 0) {
    lines.push(...formatConversations(content.thread));
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

function handwritingRegions(strokes: StrokeElement[], author: Author): DocumentRegion[] {
  const grouped = new Map<string, StrokeElement[]>();
  const ungrouped: StrokeElement[] = [];
  for (const stroke of strokes) {
    if (stroke.groupId === undefined) {
      ungrouped.push(stroke);
      continue;
    }
    const members = grouped.get(stroke.groupId);
    if (members) members.push(stroke);
    else grouped.set(stroke.groupId, [stroke]);
  }

  const fromGroups: DocumentRegion[] = [...grouped.values()].flatMap((members) => {
    const bounds = rectUnion(members);
    return bounds ? [{ kind: 'handwriting', author, bounds }] : [];
  });
  const fromClusters: DocumentRegion[] = clusterStrokes(ungrouped).map(({ bounds }) => ({
    kind: 'handwriting',
    author,
    bounds,
  }));
  return [...fromGroups, ...fromClusters];
}

function elementRegion(
  element: Exclude<CanvasElement, StrokeElement>,
  fileAddress: (assetId: string) => string | null,
): DocumentRegion {
  const bounds: Rect = {
    x: element.x,
    y: element.y,
    width: element.width,
    height: element.height,
  };
  switch (element.type) {
    case 'text':
      return { kind: 'text', author: element.author, bounds, text: element.text };
    case 'block':
      return {
        kind: `block (${element.data.kind})`,
        author: element.author,
        bounds,
        title: element.data.title,
        text: blockSource(element.data),
      };
    case 'annotation':
      return {
        kind: `annotation (${element.style})`,
        author: element.author,
        bounds,
        text: element.note,
      };
    case 'image':
      return {
        kind: 'image',
        author: element.author,
        bounds,
        fileLink: fileAddress(element.assetId) ?? undefined,
      };
    case 'pdf-page':
      return {
        kind: 'pdf-page',
        author: element.author,
        bounds,
        title: `Page ${element.pageNumber}`,
      };
    default:
      return assertNever(element);
  }
}

function formatRegion(region: DocumentRegion, number: number): string[] {
  const lines = [
    `### ${number}. ${region.kind}`,
    `- Author: ${region.author}`,
    `- Place: ${formatRect(region.bounds)}`,
  ];
  if (region.title) lines.push(`- Title: ${region.title}`);
  if (region.fileLink) lines.push(`- File: [${region.fileLink}](${region.fileLink})`);
  if (region.text !== undefined && region.text !== '') {
    lines.push('', quoteLines(region.text));
  }
  return lines;
}

function formatConversations(thread: readonly StoredChatMessage[]): string[] {
  const groups = groupThreads(thread);
  const lines = [groups.length > 1 ? '## Conversations' : '## Conversation', ''];
  groups.forEach((messages, index) => {
    if (groups.length > 1) lines.push(`### Conversation ${index + 1}`, '');
    for (const message of messages) {
      const speaker = message.role === 'user' ? 'User' : 'Assistant';
      lines.push(`**${speaker}** (${message.createdAt}):`, '', quoteLines(message.text), '');
    }
  });
  return lines;
}

function groupThreads(thread: readonly StoredChatMessage[]): StoredChatMessage[][] {
  const byId = new Map<string, StoredChatMessage[]>();
  for (const message of thread) {
    const key = message.threadId ?? '';
    const list = byId.get(key);
    if (list) list.push(message);
    else byId.set(key, [message]);
  }
  return [...byId.values()];
}

function formatKind({ kind, pageCount }: DocumentMeta): string {
  if (kind !== 'pdf') return 'draft';
  if (!pageCount) return 'pdf';
  return `pdf (${pageCount} ${pageCount === 1 ? 'page' : 'pages'})`;
}

function formatSize(bounds: Rect | null): string {
  if (!bounds) return 'empty';
  return `${round(bounds.width)} × ${round(bounds.height)} canvas units (x: ${round(bounds.x)}, y: ${round(bounds.y)})`;
}

function formatCamera(camera: DocumentContent['camera']): string {
  if (!camera) return 'default (fit content)';
  const zoom = Math.round(camera.zoom * 100) / 100;
  return `x: ${round(camera.x)}, y: ${round(camera.y)}, zoom: ${zoom}`;
}

function formatRect({ x, y, width, height }: Rect): string {
  return `x: ${round(x)}, y: ${round(y)}, ${round(width)} × ${round(height)} canvas units`;
}

function quoteLines(text: string): string {
  return text
    .split('\n')
    .map((line) => (line === '' ? '>' : `> ${line}`))
    .join('\n');
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
