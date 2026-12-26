import { blockSource } from '@/features/blocks';
import {
  clusterStrokes,
  inReadingOrder,
  rectUnion,
  sceneElements,
  type Author,
  type CanvasElement,
  type Rect,
  type SceneData,
  type StrokeElement,
} from '@/features/canvas';
import { assertNever } from '@/shared/lib/assert';

export interface DocumentRegion {
  kind: string;
  author: Author;
  bounds: Rect;
  title?: string;

  text?: string;

  assetId?: string;
}

export function findDocumentRegions(scene: SceneData): DocumentRegion[] {
  const elements = sceneElements(scene);
  const strokes = elements.filter((element) => element.type === 'stroke');
  const writing = (['user', 'ai'] as const).flatMap((author) =>
    boundsOfWriting(strokes.filter((stroke) => stroke.author === author)).map((bounds) => ({
      kind: 'handwriting',
      author,
      bounds,
    })),
  );
  const others = elements.flatMap((element) =>
    element.type === 'stroke' ? [] : [describeElement(element)],
  );
  return inReadingOrder([...writing, ...others]);
}

function boundsOfWriting(strokes: StrokeElement[]): Rect[] {
  const groups = new Map<string, StrokeElement[]>();
  for (const stroke of strokes) {
    if (stroke.groupId === undefined) continue;
    const group = groups.get(stroke.groupId);
    if (group) group.push(stroke);
    else groups.set(stroke.groupId, [stroke]);
  }
  const single = strokes.filter(({ groupId }) => groupId === undefined);
  return [
    ...[...groups.values()].flatMap((group) => rectUnion(group) ?? []),
    ...clusterStrokes(single).map(({ bounds }) => bounds),
  ];
}

function describeElement(element: Exclude<CanvasElement, StrokeElement>): DocumentRegion {
  const { author, x, y, width, height } = element;
  const place = { author, bounds: { x, y, width, height } };
  switch (element.type) {
    case 'text':
      return { ...place, kind: 'text', text: element.text };
    case 'block': {
      const { data } = element;
      return {
        ...place,
        kind: `block (${data.kind})`,
        title: data.title,
        text: blockSource(data),
      };
    }
    case 'annotation':
      return { ...place, kind: `annotation (${element.style})`, text: element.note };
    case 'image':
      return { ...place, kind: 'image', assetId: element.assetId };
    case 'pdf-page':
      return { ...place, kind: 'pdf-page', title: `Page ${element.pageNumber}` };
    default:
      return assertNever(element);
  }
}
