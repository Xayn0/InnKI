/** Drives the tools the way the PointerRouter does and checks what ends up in the scene. */
import { beforeEach, describe, expect, it } from 'vitest';
import { CameraController } from '../engine/CameraController';
import { screenToWorld } from '../model/camera';
import type { CanvasElement, TextElement } from '../model/types';
import { createSceneStore, type SceneStore } from '../state/sceneStore';
import { useToolStore, type ToolName } from '../state/toolStore';
import { createViewStore, type ViewStore } from '../state/viewStore';
import { sceneOf, strokeOf } from '../testing/fixtures';
import { commitText } from '../text/textEditing';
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
  return { pointerType, current, samples: [current], predicted: [] };
}

/** Presses at the first point, moves through the rest, and returns the tool without releasing. */
function press(name: ToolName, path: XY[]) {
  const camera = new CameraController(view);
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
    drag('hand', [
      [100, 100],
      [130, 90],
    ]);
    expect(view.getState().camera).toEqual({ x: -30, y: 10, zoom: 1 });
  });
});

describe('text', () => {
  const lastText = () => elements().findLast((e): e is TextElement => e.type === 'text');

  it('starts typing where the user taps and stores the result', () => {
    drag('text', [[400, 400]]);
    expect(view.getState().editing).toMatchObject({ isNew: true, element: { x: 400 } });
    commitText(store, view, 'n is even  ');
    expect(lastText()?.text).toBe('n is even');
    expect(view.getState().editing).toBeNull();
  });

  it('discards text that stays empty', () => {
    drag('text', [[400, 400]]);
    commitText(store, view, '  \n ');
    expect(ids()).toEqual(['top', 'bottom']);
    expect(store.getState().canUndo).toBe(false);
  });

  it('removes a text that was emptied, undoably', () => {
    drag('text', [[400, 400]]);
    commitText(store, view, 'hello');
    const text = lastText();
    view.setState({ editing: text ? { element: text, isNew: false } : null });
    commitText(store, view, '');
    expect(lastText()).toBeUndefined();
    store.getState().undo();
    expect(lastText()).toEqual(text);
  });

  it('only closes the open editor when tapping elsewhere', () => {
    drag('text', [[400, 400]]);
    const tool = press('text', [[600, 600]]);
    // The canvas takes focus on press, which makes the editor save and close.
    commitText(store, view, 'done');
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
