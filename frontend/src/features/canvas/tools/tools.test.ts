/** Drives the tools the way the PointerRouter does and checks what ends up in the scene. */
import { beforeEach, describe, expect, it } from 'vitest';
import { CameraController } from '../engine/CameraController';
import { screenToWorld } from '../model/camera';
import type { CanvasElement } from '../model/types';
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
  store = createSceneStore(sceneOf(top, bottom));
  view = createViewStore({ x: 0, y: 0, zoom: 1 });
  view.setState({ viewport: { width: 1000, height: 800 } });
});

function event([x, y]: XY, pointerType: ToolPointerEvent['pointerType'] = 'pen') {
  time += 10;
  const screen = { x, y };
  const world = screenToWorld(view.getState().camera, screen);
  const current: PointerSample = { screen, world, pressure: 0.7, time };
  return { pointerType, current, samples: [current] };
}

/** Presses at the first point, moves through the rest, and returns the tool without releasing. */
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
    // 6 world units away: within reach at 100%, out of reach at 400%.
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
    // The canvas takes focus on press, which closes the editor.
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
