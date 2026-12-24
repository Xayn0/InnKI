/** Checks on real DOM events that writing survives whatever tablets and hands do to it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyScene } from '../../model/types';
import { createSceneStore, type SceneStore } from '../../state/sceneStore';
import { useToolStore } from '../../state/toolStore';
import { createViewStore, type ViewStore } from '../../state/viewStore';
import { createTools } from '../../tools/createTools';
import { CameraController } from '../CameraController';
import { PointerRouter } from './PointerRouter';

type PointerType = 'pen' | 'touch' | 'mouse';

let surface: HTMLElement;
let store: SceneStore;
let view: ViewStore;
let router: PointerRouter;
const onUndoTap = vi.fn();

beforeEach(() => {
  useToolStore.setState({
    tool: 'pen',
    fingerDrawing: true,
    penSeen: false,
    penHasPressure: false,
  });
  onUndoTap.mockClear();
  surface = document.createElement('div');
  // jsdom has no pointer capture.
  surface.setPointerCapture = () => {};
  store = createSceneStore(createEmptyScene());
  view = createViewStore({ x: 0, y: 0, zoom: 1 });
  const camera = new CameraController(store, view);
  const settings = useToolStore;
  const tools = createTools({ store, view, camera, settings });
  const onPress = () => {};
  router = new PointerRouter({ surface, store, view, camera, settings, tools, onPress, onUndoTap });
});

afterEach(() => router.dispose());

function fire(type: string, pointerType: PointerType, pointerId: number, x: number, time: number) {
  const buttons = type === 'pointerup' ? 0 : 1;
  const init = { pointerType, pointerId, clientX: x, clientY: 100, buttons, pressure: 0.5 };
  const event = new PointerEvent(type, { ...init, bubbles: true, cancelable: true });
  Object.defineProperty(event, 'timeStamp', { value: time });
  surface.dispatchEvent(event);
}

/** Presses and moves 90 px to the right, without lifting. */
function startWriting(pointerType: PointerType, pointerId = 1, time = 0) {
  fire('pointerdown', pointerType, pointerId, 10, time);
  for (let step = 1; step <= 9; step++) {
    fire('pointermove', pointerType, pointerId, 10 + step * 10, time + step * 10);
  }
}

function tapWithTwoFingers(time: number) {
  fire('pointerdown', 'touch', 11, 300, time);
  fire('pointerdown', 'touch', 12, 380, time + 10);
  fire('pointerup', 'touch', 11, 300, time + 80);
  fire('pointerup', 'touch', 12, 380, time + 90);
}

const strokeWidths = () =>
  store.getState().scene.order.map((id) => store.getState().scene.elements[id]?.width ?? 0);

describe('writing is never lost', () => {
  it.each(['pointercancel', 'lostpointercapture'])('keeps a pen stroke after %s', (type) => {
    startWriting('pen');
    fire(type, 'pen', 1, 0, 100);
    expect(strokeWidths()).toHaveLength(1);
    expect(strokeWidths()[0]).toBeGreaterThan(85);
  });

  it('keeps a finger stroke going when the hand touches the screen', () => {
    startWriting('touch');
    fire('pointerdown', 'touch', 2, 300, 100);
    fire('pointermove', 'touch', 2, 330, 110);
    fire('pointermove', 'touch', 1, 150, 120);
    fire('pointerup', 'touch', 2, 330, 130);
    fire('pointerup', 'touch', 1, 150, 140);
    expect(strokeWidths()).toHaveLength(1);
    expect(strokeWidths()[0]).toBeGreaterThan(135);
    expect(view.getState().camera).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it('keeps a stroke whose release got lost when the pen comes down again', () => {
    startWriting('pen');
    startWriting('pen', 2, 200);
    fire('pointerup', 'pen', 2, 100, 300);
    expect(strokeWidths()).toHaveLength(2);
  });

  it('keeps the stroke when the canvas closes', () => {
    startWriting('pen');
    router.dispose();
    expect(strokeWidths()).toHaveLength(1);
  });

  it('does not take the writing hand for a tap to undo', () => {
    startWriting('pen');
    fire('pointerup', 'pen', 1, 100, 100);
    tapWithTwoFingers(600);
    expect(strokeWidths()).toHaveLength(1);
    expect(onUndoTap).not.toHaveBeenCalled();
  });
});

describe('finger gestures', () => {
  it('undoes with a two-finger tap and says so', () => {
    startWriting('pen');
    fire('pointerup', 'pen', 1, 100, 100);
    tapWithTwoFingers(2000);
    expect(strokeWidths()).toHaveLength(0);
    expect(onUndoTap).toHaveBeenCalledOnce();
  });

  it('does nothing when there is nothing to undo', () => {
    tapWithTwoFingers(2000);
    expect(onUndoTap).not.toHaveBeenCalled();
  });

  it('pinches without leaving a mark when both fingers land before drawing', () => {
    fire('pointerdown', 'touch', 1, 200, 0);
    fire('pointerdown', 'touch', 2, 300, 40);
    for (let step = 1; step <= 6; step++) {
      fire('pointermove', 'touch', 2, 300 + step * 20, 40 + step * 10);
    }
    fire('pointerup', 'touch', 1, 200, 120);
    fire('pointerup', 'touch', 2, 420, 120);
    expect(strokeWidths()).toHaveLength(0);
    expect(view.getState().camera.zoom).toBeGreaterThan(1.3);
  });
});

describe('the buttons of a pen', () => {
  function pen(type: string, [x, y]: [number, number], buttons: number, time: number) {
    const init = { pointerType: 'pen', pointerId: 1, clientX: x, clientY: y, pressure: 0.5 };
    const event = new PointerEvent(type, { ...init, buttons, bubbles: true, cancelable: true });
    Object.defineProperty(event, 'timeStamp', { value: time });
    surface.dispatchEvent(event);
  }

  /** A line from (10, 100) to (100, 100). */
  function writeLine() {
    startWriting('pen');
    fire('pointerup', 'pen', 1, 100, 100);
  }

  function circleTheLine(buttons: number) {
    pen('pointerdown', [0, 50], buttons, 200);
    pen('pointermove', [130, 50], buttons, 210);
    pen('pointermove', [130, 150], buttons, 220);
    pen('pointermove', [0, 150], buttons, 230);
  }

  it('erases with the eraser button', () => {
    writeLine();
    pen('pointerdown', [50, 100], 32, 200);
    pen('pointermove', [60, 100], 32, 210);
    pen('pointerup', [60, 100], 0, 220);
    expect(strokeWidths()).toHaveLength(0);
  });

  it('erases while the eraser button is held during a stroke, and writes again afterwards', () => {
    writeLine();
    pen('pointerdown', [300, 100], 1, 200);
    pen('pointermove', [400, 100], 1, 210);
    pen('pointermove', [60, 100], 32, 220);
    pen('pointermove', [50, 100], 32, 230);
    pen('pointermove', [500, 100], 1, 240);
    pen('pointermove', [600, 100], 1, 250);
    pen('pointerup', [600, 100], 0, 260);
    // The first line is erased. What was written before and after pressing the button is kept.
    expect(strokeWidths()).toHaveLength(2);
    for (const width of strokeWidths()) expect(width).toBeGreaterThan(98);
  });

  it.each([2, 3])('selects with the side button (buttons %i)', (buttons) => {
    writeLine();
    circleTheLine(buttons);
    // Letting go of the button before lifting the pen still completes the selection.
    pen('pointermove', [0, 60], 1, 240);
    pen('pointerup', [0, 60], 0, 250);
    expect(store.getState().selection).toHaveLength(1);
    expect(strokeWidths()).toHaveLength(1);
    expect(useToolStore.getState().tool).toBe('pen');
  });

  it('moves the selection with the tip alone, and writes elsewhere', () => {
    writeLine();
    circleTheLine(2);
    pen('pointerup', [0, 150], 0, 240);

    const [id = ''] = store.getState().selection;
    const before = store.getState().scene.elements[id]?.y ?? 0;
    pen('pointerdown', [50, 100], 1, 300);
    pen('pointermove', [50, 300], 1, 310);
    pen('pointerup', [50, 300], 0, 320);
    expect(store.getState().scene.elements[id]?.y).toBeCloseTo(before + 200);
    expect(strokeWidths()).toHaveLength(1);

    startWriting('pen', 1, 400);
    fire('pointerup', 'pen', 1, 100, 500);
    expect(strokeWidths()).toHaveLength(2);
    expect(store.getState().selection).toHaveLength(0);
  });
});

/** What an XP-Pen sends while its eraser button is held: a pen tip like any other, without pressure. */
describe('an eraser button that the browser does not recognize', () => {
  function tip(type: string, x: number, pressure: number, time: number) {
    const buttons = type === 'pointerup' ? 0 : 1;
    const init = { pointerType: 'pen', pointerId: 1, clientX: x, clientY: 100, buttons, pressure };
    const event = new PointerEvent(type, { ...init, bubbles: true, cancelable: true });
    Object.defineProperty(event, 'timeStamp', { value: time });
    surface.dispatchEvent(event);
  }

  function scribble(from: number, pressures: number[], start: number) {
    tip('pointerdown', from, pressures[0] ?? 0, start);
    pressures.forEach((pressure, index) => {
      tip('pointermove', from + index * 10, pressure, start + 5 + index * 5);
    });
    tip('pointerup', from + (pressures.length - 1) * 10, 0, start + 100);
  }

  const written = [0.13, 0.2, 0.3, 0.32, 0.31];

  it('erases when the tip has no pressure', () => {
    scribble(10, written, 0);
    scribble(20, [0, 0, 0], 200);
    expect(strokeWidths()).toHaveLength(0);
  });

  it('goes on erasing when the pen is pressed on the tablet after hovering', () => {
    scribble(10, written, 0);
    scribble(200, written, 200);
    // Hovers away from any ink first, then touches and moves over the second line.
    scribble(130, [0, 0, 0, 0, 0, 0, 0, 0.2, 0.4, 0.4, 0.4, 0.4], 400);
    expect(strokeWidths()).toHaveLength(1);
  });

  it('goes on erasing when touching starts a new contact', () => {
    scribble(10, written, 0);
    tip('pointerdown', 300, 0, 200);
    for (let time = 205; time <= 260; time += 5) tip('pointermove', 300, 0, time);
    tip('pointerup', 300, 0, 262);
    scribble(20, [0.2, 0.3, 0.4], 270);
    expect(strokeWidths()).toHaveLength(0);
    // The next stroke, a normal moment later, writes again.
    scribble(10, written, 700);
    expect(strokeWidths()).toHaveLength(1);
  });

  it('writes, and erases nothing, when pressure follows after a very light start', () => {
    scribble(10, written, 0);
    scribble(20, [0, 0.1, 0.2, 0.3], 200);
    expect(strokeWidths()).toHaveLength(2);
  });

  it('goes on writing when the pressure drops to nothing within a stroke', () => {
    scribble(10, written, 0);
    scribble(20, [0.2, 0.3, 0, 0, 0.2], 200);
    expect(strokeWidths()).toHaveLength(2);
  });

  it('writes with a pen that never reports pressure', () => {
    scribble(10, [0, 0, 0, 0], 0);
    scribble(20, [0, 0, 0, 0], 200);
    expect(strokeWidths()).toHaveLength(2);
  });
});
