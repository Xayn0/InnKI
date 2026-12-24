/** Builders shared by the tests of this feature: elements, scenes and a canvas without a view. */
import {
  createSceneStore,
  registerCanvas,
  type BlockElement,
  type CanvasElement,
  type CanvasHandle,
  type Rect,
  type SceneData,
  type SceneStore,
  type StrokeElement,
} from '@/features/canvas';
import type { RunContext, ShownRegion } from '../context/buildRunContext';
import type { Result } from '../proposals/PendingProposal';

const BASE = { author: 'user', createdAt: 0 } as const;

export function rect(x: number, y: number, width: number, height: number): Rect {
  return { x, y, width, height };
}

/** A result as one block, for a proposal that waits for a decision. */
export function typedResult(id: string, bounds: Rect, markdown = id): Result {
  const element: BlockElement = { ...block(id, bounds, markdown), author: 'ai' };
  return { data: element.data, elements: [element] };
}

/** A pen stroke that fills `bounds` diagonally. */
export function stroke(id: string, bounds: Rect): StrokeElement {
  return {
    ...BASE,
    ...bounds,
    id,
    type: 'stroke',
    tool: 'pen',
    color: 'ink.default',
    size: 2,
    simulatePressure: false,
    points: [0, 0, 0.5, bounds.width, bounds.height, 0.5],
  };
}

export function block(id: string, bounds: Rect, markdown = id): BlockElement {
  return { ...BASE, ...bounds, id, type: 'block', data: { kind: 'markdown', markdown } };
}

export function page(id: string, bounds: Rect): CanvasElement {
  return { ...BASE, ...bounds, id, type: 'pdf-page', locked: true, assetId: 'a', pageNumber: 1 };
}

export function sceneOf(...elements: CanvasElement[]): SceneData {
  return {
    version: 1,
    paper: 'dots',
    order: elements.map(({ id }) => id),
    elements: Object.fromEntries(elements.map((element) => [element.id, element])),
  };
}

/** A context whose image shows the world 1:1 from (0, 0), with one ink region per entry. */
export function contextWith(regions: Array<Partial<ShownRegion> & { id: string; bounds: Rect }>) {
  const full = regions.map((region): ShownRegion => ({
    kind: 'ink',
    image: 0,
    elementIds: [],
    selected: false,
    ...region,
  }));
  const context: RunContext = {
    images: [{ worldRect: rect(0, 0, 1000, 1000), widthPx: 1000, heightPx: 1000 }],
    regions: new Map(full.map((region) => [region.id, region])),
    sections: new Map(),
    answerStyle: 'typed',
    canvas: {
      documentTitle: 'Test',
      focus: 'viewport',
      scope: 'visible',
      snapshot: { imageBase64: '', mediaType: 'image/png', widthPx: 1000, heightPx: 1000 },
      moreSnapshots: [],
      isComplete: true,
      regions: [],
    },
  };
  return context;
}

/** An open canvas: a real scene store behind a handle, without rendering. */
export function openCanvas(documentId: string, store: SceneStore, viewport: Rect) {
  const revealed: Rect[] = [];
  const handle: CanvasHandle = {
    documentId,
    getScene: () => store.getState().scene,
    getSelection: () => store.getState().selection,
    getViewportWorldRect: () => viewport,
    getReadableWorldRect: () => viewport,
    getZoom: () => 1,
    getPaperCorner: () => null,
    resetZoom: () => {},
    execute: (command) => store.getState().execute(command),
    setPreview: (items) => store.getState().setPreview(items),
    revealRect: (area) => revealed.push(area),
    renderSnapshot: async (worldRect) => ({
      imageBase64: 'aW1hZ2U=',
      mediaType: 'image/png',
      worldRect,
      widthPx: worldRect.width,
      heightPx: worldRect.height,
    }),
    subscribe: (listener) =>
      store.subscribe((state, previous) => {
        if (state.scene !== previous.scene || state.selection !== previous.selection) listener();
      }),
  };
  return { revealed, close: registerCanvas(handle) };
}

export function openScene(documentId: string, scene: SceneData, viewport = rect(0, 0, 1000, 800)) {
  const store = createSceneStore(scene);
  return { store, ...openCanvas(documentId, store, viewport) };
}
