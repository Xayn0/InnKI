import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CameraController } from '../engine/CameraController';
import { screenToWorld } from '../model/camera';
import { strokeOutline } from '../model/stroke';
import type { CanvasElement, StrokeElement } from '../model/types';
import { createSceneStore, type SceneStore } from '../state/sceneStore';
import { useToolStore, type ToolName } from '../state/toolStore';
import { createViewStore, type ViewStore } from '../state/viewStore';
import { sceneOf, strokeOf, textOf } from '../testing/fixtures';
import { finishText, typeText } from '../text/textEditing';
import { createTools } from './createTools';
import type { PointerSample, ToolPointerEvent } from './Tool';

type XY = [x: number, y: number];

const top = strokeOf('top', [
  { x: 100, y: 100 },
  { x: 200, y: 100 },
]);
const bottom = strokeOf('bottom', [
  { x: 100, y: 300 },
  { x: 200, y: 300 },
]);
const loopAroundTop: XY[] = [
  [50, 50],
  [250, 50],
  [250, 150],
  [50, 150],
];

let store: SceneStore;
let view: ViewStore;
let time = 0;

beforeEach(() => {
  useToolStore.setState({ holdForShapes: true });
  store = createSceneStore(sceneOf(top, bottom));
  view = createViewStore({ x: 0, y: 0, zoom: 1 });
  view.setState({ viewport: { width: 1000, height: 800 } });
});

afterEach(() => {
  vi.useRealTimers();
});

function event([x, y]: XY, pointerType: ToolPointerEvent['pointerType'] = 'pen') {
  time += 10;
  const screen = { x, y };
  const world = screenToWorld(view.getState().camera, screen);
  const current: PointerSample = { screen, world, pressure: 0.7, time };
  return { pointerType, current, samples: [current] };
}

function press(name: ToolName, path: XY[]) {
  const camera = new CameraController(store, view);
  const tool = createTools({ store, view, camera, settings: useToolStore })[name];
  const [first = [0, 0], ...rest] = path;
  tool.onPointerDown(event(first));
  for (const point of rest) tool.onPointerMove(event(point));
  return tool;
}

function drag(name: ToolName, path: XY[]): void {
  press(name, path).onPointerUp(event(path.at(-1) ?? [0, 0]));
}

const elements = (): CanvasElement[] =>
  store.getState().scene.order.flatMap((id) => store.getState().scene.elements[id] ?? []);
const ids = () => store.getState().scene.order;

describe('pen', () => {
  it('stores a stroke with the chosen style and real pressure', () => {
    useToolStore.getState().setStyle('pen', { color: 'ink.blue', size: 4 });
    drag('pen', [
      [10, 10],
      [30, 20],
    ]);
    expect(elements().at(-1)).toMatchObject({
      type: 'stroke',
      tool: 'pen',
      color: 'ink.blue',
      size: 4,
      simulatePressure: false,
      points: [2, 2, 0.7, 22, 12, 0.7],
    });
  });

  it('leaves no trace when cancelled', () => {
    press('pen', [
      [10, 10],
      [30, 20],
    ]).onPointerCancel();
    expect(ids()).toEqual(['top', 'bottom']);
    expect(store.getState().canUndo).toBe(false);
    expect(view.getState().interaction.kind).toBe('idle');
  });
});

describe('eraser', () => {
  const acrossBoth: XY[] = [
    [150, 50],
    [150, 350],
  ];

  it('removes everything it touched as one undo step', () => {
    drag('eraser', acrossBoth);
    expect(ids()).toEqual([]);
    store.getState().undo();
    expect(ids()).toEqual(['top', 'bottom']);
  });

  it('only marks elements until it is released', () => {
    const eraser = press('eraser', acrossBoth);
    expect(ids()).toEqual(['top', 'bottom']);
    expect(view.getState().interaction).toMatchObject({ ids: new Set(['top', 'bottom']) });
    eraser.onPointerCancel();
    expect(ids()).toEqual(['top', 'bottom']);
  });

  it('is more precise when zoomed in', () => {
    const near = (zoom: number): XY => [150 * zoom, 107 * zoom];
    view.setState({ camera: { x: 0, y: 0, zoom: 4 } });
    drag('eraser', [near(4)]);
    expect(ids()).toEqual(['top', 'bottom']);
    view.setState({ camera: { x: 0, y: 0, zoom: 1 } });
    drag('eraser', [near(1)]);
    expect(ids()).toEqual(['bottom']);
  });
});

describe('lasso', () => {
  it('selects what it encloses, then moves it as one undo step', () => {
    drag('lasso', loopAroundTop);
    expect(store.getState().selection).toEqual(['top']);

    drag('lasso', [
      [150, 100],
      [170, 120],
      [190, 140],
    ]);
    expect(store.getState().scene.elements.top).toMatchObject({ x: top.x + 40, y: top.y + 40 });
    expect(store.getState().scene.elements.bottom).toBe(bottom);
    expect(store.getState().selection).toEqual(['top']);

    store.getState().undo();
    expect(store.getState().scene.elements.top).toBe(top);
  });

  it('puts the selection back when a drag is cancelled', () => {
    store.getState().setSelection(['top']);
    press('lasso', [
      [150, 100],
      [300, 300],
    ]).onPointerCancel();
    expect(store.getState().scene.elements.top).toBe(top);
    expect(store.getState().canUndo).toBe(false);
  });

  it('selects with a tap and clears with a tap on empty paper', () => {
    drag('lasso', [[150, 104]]);
    expect(store.getState().selection).toEqual(['top']);
    drag('lasso', [[600, 600]]);
    expect(store.getState().selection).toEqual([]);
  });

  it('resizes a selection from the SE and NW corners as single undo steps and clamps to paper edge', () => {
    const big = {
      ...strokeOf('big', [
        { x: 100, y: 100 },
        { x: 300, y: 200 },
      ]),
      x: 100,
      y: 100,
      width: 200,
      height: 100,
    };
    const label = textOf('label', 'fx', { x: 100, y: 100 });
    store = createSceneStore(sceneOf(big, label));
    store.getState().setSelection(['big', 'label']);

    drag('lasso', [
      [310, 210],
      [510, 310],
    ]);
    const afterGrow = store.getState().scene.elements;
    expect(afterGrow.big?.width).toBeCloseTo(400, 0);
    expect(afterGrow.big?.height).toBeCloseTo(200, 0);
    expect(afterGrow.label).toMatchObject({ fontSize: 40 });

    store.getState().undo();
    expect(store.getState().scene.elements.big).toBe(big);
    expect(store.getState().scene.elements.label).toBe(label);

    drag('lasso', [
      [90, 90],
      [-400, -400],
    ]);
    expect(store.getState().scene.elements.big?.x).toBeGreaterThanOrEqual(0);
    expect(store.getState().scene.elements.big?.y).toBeGreaterThanOrEqual(0);
  });

  it('cancels a corner resize without committing', () => {
    const big = {
      ...strokeOf('big', [
        { x: 100, y: 100 },
        { x: 300, y: 200 },
      ]),
      x: 100,
      y: 100,
      width: 200,
      height: 100,
    };
    store = createSceneStore(sceneOf(big));
    store.getState().setSelection(['big']);

    const lasso = press('lasso', [
      [310, 210],
      [510, 310],
    ]);
    expect(view.getState().interaction.kind).toBe('resizing');
    lasso.onPointerCancel();
    expect(view.getState().interaction.kind).toBe('idle');
    expect(store.getState().scene.elements.big).toBe(big);
    expect(store.getState().canUndo).toBe(false);
  });

  it('keeps the selection when tapping a corner handle without dragging', () => {
    store.getState().setSelection(['top']);
    drag('lasso', [[top.x + top.width + 10, top.y + top.height + 10]]);
    expect(store.getState().selection).toEqual(['top']);
  });

  it('aborts an active resize if the selection or target element changes mid-gesture', () => {
    const big = {
      ...strokeOf('big', [
        { x: 100, y: 100 },
        { x: 300, y: 200 },
      ]),
      x: 100,
      y: 100,
      width: 200,
      height: 100,
    };
    store = createSceneStore(sceneOf(big));
    store.getState().setSelection(['big']);
    const lasso = press('lasso', [
      [310, 210],
      [510, 310],
    ]);
    store.getState().setSelection([]);
    lasso.onPointerUp({
      current: { world: { x: 510, y: 310 }, screen: { x: 510, y: 310 }, time: 100, pressure: 0.5 },
      samples: [],
      pointerType: 'mouse',
    });
    expect(store.getState().scene.elements.big).toBe(big);
    expect(store.getState().canUndo).toBe(false);
  });

  it('preserves a new selection when pointer moves after mid-resize cancellation before release', () => {
    const first = {
      ...strokeOf('first', [
        { x: 100, y: 100 },
        { x: 300, y: 200 },
      ]),
      x: 100,
      y: 100,
      width: 200,
      height: 100,
    };
    const other = strokeOf('other', [
      { x: 500, y: 500 },
      { x: 540, y: 520 },
    ]);
    store = createSceneStore(sceneOf(first, other));
    store.getState().setSelection(['first']);
    const lasso = press('lasso', [
      [310, 210],
      [410, 260],
    ]);
    store.getState().setSelection(['other']);
    lasso.onPointerMove(event([450, 290], 'mouse'));
    lasso.onPointerUp(event([900, 700], 'mouse'));
    expect(store.getState().selection).toEqual(['other']);
    expect(store.getState().scene.elements.first).toBe(first);
  });
});

describe('hand', () => {
  it('drags the paper with the pointer', () => {
    view.setState({ camera: { x: 50, y: 0, zoom: 1 } });
    drag('hand', [
      [100, 100],
      [130, 90],
    ]);
    expect(view.getState().camera).toEqual({ x: 20, y: 10, zoom: 1 });
  });
});

describe('text', () => {
  it('starts typing where the user taps', () => {
    drag('text', [[400, 400]]);
    expect(view.getState().editing?.element).toMatchObject({ x: 400, text: '' });
    typeText(store, view, 'n is even', { width: 90, height: 28 });
    expect(elements().at(-1)).toMatchObject({ x: 400, text: 'n is even' });
  });

  it('opens the text that was tapped', () => {
    const text = textOf('text', 'n is even', { x: 400, y: 400 });
    store = createSceneStore(sceneOf(text));
    drag('text', [[410, 410]]);
    expect(view.getState().editing?.element).toBe(text);
  });

  it('only closes the open editor when tapping elsewhere', () => {
    drag('text', [[400, 400]]);
    const tool = press('text', [[600, 600]]);

    finishText(store, view);
    tool.onPointerUp(event([600, 600]));
    expect(view.getState().editing).toBeNull();
  });

  it('ignores a drag', () => {
    drag('text', [
      [400, 400],
      [500, 400],
    ]);
    expect(view.getState().editing).toBeNull();
  });
});

describe('at the edge of the paper', () => {
  beforeEach(() => view.setState({ camera: { x: -24, y: -76, zoom: 1 } }));

  it('ink ends there, and nothing is kept of a stroke beside the paper', () => {
    drag('pen', [
      [5, 200],
      [15, 300],
    ]);
    expect(ids()).toEqual(['top', 'bottom']);
    expect(store.getState().canUndo).toBe(false);

    drag('pen', [
      [60, 200],
      [4, 230],
      [60, 260],
    ]);
    const [, , stroke] = Object.values(store.getState().scene.elements);
    expect(stroke).toMatchObject({ type: 'stroke', x: 0 });
  });

  it('a dragged selection stops there', () => {
    store.getState().setSelection(['top', 'bottom']);
    drag('lasso', [
      [174, 176],
      [-200, 176],
    ]);
    const { elements } = store.getState().scene;
    expect(elements.top).toMatchObject({ x: 0, y: top.y });
    expect(elements.bottom).toMatchObject({ x: 0, y: bottom.y });
  });

  it('a text starts on the paper, and not at all beside it', () => {
    drag('text', [[10, 200]]);
    expect(view.getState().editing).toBeNull();
    drag('text', [[100, 78]]);
    expect(view.getState().editing?.element).toMatchObject({ x: 76, y: 0 });
  });
});

describe('draw and hold for clean shapes', () => {
  const roughLine: XY[] = Array.from({ length: 16 }, (_, i) => [
    100 + i * 16,
    200 + Math.sin(i * 0.9) * 4 + i * 0.3,
  ]);
  const lineEnd: XY = roughLine.at(-1) ?? [340, 204];

  function holdPath(
    name: 'pen' | 'highlighter',
    path: XY[],
    pointerType: ToolPointerEvent['pointerType'] = 'pen',
    holdMs = 650,
  ) {
    const camera = new CameraController(store, view);
    const tool = createTools({ store, view, camera, settings: useToolStore })[name];
    const [first = [0, 0], ...rest] = path;
    tool.onPointerDown(event(first, pointerType));
    for (const point of rest) {
      vi.advanceTimersByTime(16);
      tool.onPointerMove(event(point, pointerType));
    }
    vi.advanceTimersByTime(holdMs);
    return tool;
  }

  it.each<[ToolName & ('pen' | 'highlighter'), ToolPointerEvent['pointerType']]>([
    ['pen', 'pen'],
    ['pen', 'touch'],
    ['pen', 'mouse'],
    ['highlighter', 'pen'],
    ['highlighter', 'mouse'],
  ])('snaps after holding 0.6 s with %s (%s) and supports two-step undo', (toolName, pointer) => {
    vi.useFakeTimers();
    const tool = holdPath(toolName, roughLine, pointer, 650);
    expect(view.getState().interaction).toMatchObject({
      kind: 'drawing',
      style: { tool: toolName, simulatePressure: false },
    });

    tool.onPointerUp(event(lineEnd, pointer));
    const clean = elements().at(-1) as StrokeElement;
    expect(clean).toMatchObject({ type: 'stroke', tool: toolName, simulatePressure: false });
    expect(clean.points[1]).toBeCloseTo(clean.points.at(-2) ?? 0, 2);

    store.getState().undo();
    const rough = elements().at(-1) as StrokeElement;
    expect(rough.id).toBe(clean.id);
    expect(rough.simulatePressure).toBe(pointer !== 'pen');
    expect(rough.points).not.toEqual(clean.points);

    store.getState().undo();
    expect(ids()).toEqual(['top', 'bottom']);

    store.getState().redo();
    expect((elements().at(-1) as StrokeElement).points).toEqual(rough.points);
    store.getState().redo();
    expect((elements().at(-1) as StrokeElement).points).toEqual(clean.points);
  });

  it.each<[string, { path: XY[]; holdMs: number; enabled?: boolean }]>([
    ['released before 0.6 s', { path: roughLine, holdMs: 450 }],
    ['setting is off', { path: roughLine, holdMs: 900, enabled: false }],
    [
      'drawing a small letter',
      {
        path: [
          [100, 100],
          [104, 114],
          [112, 122],
          [120, 112],
          [118, 98],
        ],
        holdMs: 1200,
      },
    ],
  ])('leaves rough ink untouched when %s', (_, { path, holdMs, enabled = true }) => {
    vi.useFakeTimers();
    useToolStore.getState().setHoldForShapes(enabled);
    const tool = holdPath('pen', path, 'pen', holdMs);
    tool.onPointerUp(event(path.at(-1) ?? [0, 0]));
    const stroke = elements().at(-1) as StrokeElement;
    expect(stroke.points.length).toBe(path.length * 3);

    store.getState().undo();
    expect(ids()).toEqual(['top', 'bottom']);
  });

  it('tolerates minor tip wobble during the hold, adjusts on drag, and cancels cleanly', () => {
    vi.useFakeTimers();
    const tool = holdPath('pen', roughLine, 'pen', 300);

    tool.onPointerMove(event([lineEnd[0] + 2, lineEnd[1] - 1]));
    vi.advanceTimersByTime(350);
    expect(view.getState().interaction).toMatchObject({
      kind: 'drawing',
      style: { simulatePressure: false },
    });

    tool.onPointerMove(event([500, 204]));
    tool.onPointerUp(event([500, 204]));
    const stretched = elements().at(-1) as StrokeElement;
    expect(stretched.x + stretched.width).toBeGreaterThan(495);

    holdPath('pen', roughLine, 'pen', 300).onPointerCancel();
    vi.advanceTimersByTime(500);
    expect(view.getState().interaction.kind).toBe('idle');
  });

  it('produces identical stored points and outlines for normal strokes with holdForShapes on vs off', () => {
    const strokes: Array<{
      pointerType: ToolPointerEvent['pointerType'];
      samples: Array<{ x: number; y: number; pressure: number }>;
    }> = [
      {
        pointerType: 'pen',
        samples: Array.from({ length: 30 }, (_, i) => ({
          x: 60 + i * 7,
          y: 120 + Math.sin(i * 0.4) * 14,
          pressure: 0.25 + 0.55 * Math.sin((i / 29) * Math.PI),
        })),
      },
      {
        pointerType: 'touch',
        samples: Array.from({ length: 24 }, (_, i) => ({
          x: 200 + Math.cos(i * 0.25) * 30,
          y: 260 + Math.sin(i * 0.25) * 18,
          pressure: 0.5,
        })),
      },
      {
        pointerType: 'mouse',
        samples: Array.from({ length: 18 }, (_, i) => ({
          x: 400 + i * 10,
          y: 350 - i * 3 + Math.sin(i) * 4,
          pressure: 0.5,
        })),
      },
    ];

    const recordAll = (holdForShapes: boolean): StrokeElement[] => {
      useToolStore.setState({ holdForShapes });
      const localStore = createSceneStore(sceneOf());
      const localView = createViewStore({ x: 0, y: 0, zoom: 1 });
      localView.setState({ viewport: { width: 1000, height: 800 } });
      const pen = createTools({
        store: localStore,
        view: localView,
        camera: new CameraController(localStore, localView),
        settings: useToolStore,
      }).pen;
      let t = 0;
      const toEvent = (
        pointerType: ToolPointerEvent['pointerType'],
        x: number,
        y: number,
        pressure: number,
      ): ToolPointerEvent => {
        t += 8;
        const sample: PointerSample = { screen: { x, y }, world: { x, y }, pressure, time: t };
        return { pointerType, current: sample, samples: [sample] };
      };
      for (const { pointerType, samples } of strokes) {
        samples.forEach(({ x, y, pressure }, index) => {
          const ev = toEvent(pointerType, x, y, pressure);
          if (index === 0) pen.onPointerDown(ev);
          else pen.onPointerMove(ev);
        });
        const last = samples.at(-1);
        if (last) pen.onPointerUp(toEvent(pointerType, last.x, last.y, 0));
      }
      return localStore
        .getState()
        .scene.order.map((id) => localStore.getState().scene.elements[id] as StrokeElement);
    };

    const withOff = recordAll(false);
    const withOn = recordAll(true);
    expect(withOn).toHaveLength(withOff.length);
    withOff.forEach((a, i) => {
      const b = withOn[i];
      expect(b).toBeDefined();
      if (!b) return;
      expect(b.points).toEqual(a.points);
      expect({ x: b.x, y: b.y, width: b.width, height: b.height, p: b.simulatePressure }).toEqual({
        x: a.x,
        y: a.y,
        width: a.width,
        height: a.height,
        p: a.simulatePressure,
      });
      expect(strokeOutline(b.points, b)).toEqual(strokeOutline(a.points, a));
    });
  });
});
