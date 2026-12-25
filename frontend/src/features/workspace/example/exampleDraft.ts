/**
 * The draft behind "See an example" on the empty dashboard. It shows what the app is for: a handwritten question
 * with the AI's answer next to it. Its elements are recognized by their ids, so the example can be
 * cleared without touching anything the user has written in the meantime.
 */
import { sizeBlock } from '@/features/blocks';
import {
  createEmptyScene,
  type BlockElement,
  type CanvasElement,
  type ElementId,
  type Point,
  type SceneData,
  type StrokeElement,
} from '@/features/canvas/model/types';
import type { CreateDocumentInput, DocumentContent } from '@/services/persistence';
import { EXAMPLE_STROKES } from './exampleInk';

export const EXAMPLE_TITLE = 'Subsets of S';
const ID_PREFIX = 'example-';
const PEN_SIZE = 4;
/** Where the handwriting starts on the paper. */
const INK_POSITION: Point = { x: 48, y: 56 };
/** Top-left corner of the answer, to the right of the handwriting. */
const ANSWER_POSITION: Point = { x: 416, y: 40 };

const ANSWER = `| Size | Subsets |
|:--|:--|
| 0 | $\\varnothing$ |
| 1 | $\\{1\\},\\ \\{2\\},\\ \\{3\\}$ |
| 2 | $\\{1,2\\},\\ \\{1,3\\},\\ \\{2,3\\}$ |
| 3 | $\\{1,2,3\\}$ |

$|P(S)| = 2^3 = 8$`;

export async function createExampleDraft(): Promise<Omit<CreateDocumentInput, 'folderId'>> {
  const elements: CanvasElement[] = [
    ...EXAMPLE_STROKES.map((points, index) => strokeElement(`${ID_PREFIX}ink-${index}`, points)),
    await answerElement(),
  ];
  const scene: SceneData = {
    ...createEmptyScene(),
    elements: Object.fromEntries(elements.map((element) => [element.id, element])),
    order: elements.map((element) => element.id),
  };
  return {
    kind: 'draft',
    title: EXAMPLE_TITLE,
    content: { scene, camera: null, thread: [] },
  };
}

/** The ids of example elements that are still in the scene. */
export function exampleElementIds(scene: SceneData): ElementId[] {
  return scene.order.filter((id) => id.startsWith(ID_PREFIX));
}

/** False for an empty draft and for the example as long as nobody has added anything to it. */
export function hasOwnWork({ scene, thread }: DocumentContent): boolean {
  return thread.length > 0 || scene.order.some((id) => !id.startsWith(ID_PREFIX));
}

function strokeElement(id: ElementId, points: Point[]): StrokeElement {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const left = Math.min(...xs) - PEN_SIZE / 2;
  const top = Math.min(...ys) - PEN_SIZE / 2;
  return {
    id,
    type: 'stroke',
    author: 'user',
    createdAt: Date.now(),
    x: INK_POSITION.x + left,
    y: INK_POSITION.y + top,
    width: Math.max(...xs) + PEN_SIZE / 2 - left,
    height: Math.max(...ys) + PEN_SIZE / 2 - top,
    tool: 'pen',
    color: 'ink.default',
    size: PEN_SIZE,
    points: points.flatMap(({ x, y }) => [x - left, y - top, 0.5]),
    // Simulated pressure depends on the speed of the pen, which these points do not have.
    simulatePressure: false,
  };
}

async function answerElement(): Promise<BlockElement> {
  const data: BlockElement['data'] = {
    kind: 'markdown',
    title: 'All subsets of S = {1, 2, 3}',
    markdown: ANSWER,
  };
  const size = await sizeBlock(data, 'narrow');
  return {
    id: `${ID_PREFIX}answer`,
    type: 'block',
    author: 'ai',
    createdAt: Date.now(),
    ...ANSWER_POSITION,
    ...size,
    data,
  };
}
