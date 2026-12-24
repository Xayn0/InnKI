import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RemoveElementsCommand } from '../commands/RemoveElementsCommand';
import { worldToScreen } from '../model/camera';
import { cornerCamera, EDGE_PX } from '../model/paper';
import { createEmptyScene, type SceneData } from '../model/types';
import { createSceneStore } from '../state/sceneStore';
import { createViewStore } from '../state/viewStore';
import { blockOf, pageOf, sceneOf } from '../testing/fixtures';
import { CameraController } from './CameraController';

const CORNER = { x: 0, y: 0 };
const notes = sceneOf(blockOf('a', { x: 40, y: 40, width: 600, height: 1500 }));

function open(scene: SceneData) {
  const store = createSceneStore(scene);
  const view = createViewStore(cornerCamera(CORNER));
  view.setState({ viewport: { width: 1000, height: 800 } });
  const controller = new CameraController(store, view);
  const camera = () => view.getState().camera;
  const cornerOnScreen = () => worldToScreen(camera(), CORNER);
  return { store, view, controller, camera, cornerOnScreen };
}

describe('direct movements', () => {
  it('stop at the corner, and then nothing is painted again', () => {
    const { view, controller, camera } = open(notes);
    const onChange = vi.fn();
    view.subscribe(onChange);
    controller.panBy({ x: 300, y: 300 });
    expect(onChange).not.toHaveBeenCalled();

    controller.panBy({ x: 500, y: -200 });
    expect(camera()).toEqual({ x: -EDGE_PX.x, y: 200 - EDGE_PX.y, zoom: 1 });
  });

  it('leave the corner still when the user pinches there', () => {
    const { controller, cornerOnScreen } = open(notes);
    for (let step = 0; step < 5; step += 1) {
      controller.pinch({ pan: { x: 2, y: 3 }, center: { x: 500, y: 400 }, scale: 0.8 });
      expect(cornerOnScreen().x).toBeCloseTo(EDGE_PX.x);
      expect(cornerOnScreen().y).toBeCloseTo(EDGE_PX.y);
    }
  });

  it('are not limited in a PDF', () => {
    const page = pageOf('p', { x: 0, y: 0, width: 816, height: 1056 });
    const { controller, camera } = open(sceneOf(page));
    controller.panBy({ x: 5000, y: 0 });
    expect(camera().x).toBe(-EDGE_PX.x - 5000);
  });

  it('do not pull back a view that an undo has left out of bounds', () => {
    const { store, view, controller, camera } = open(
      sceneOf(blockOf('far', { x: 0, y: 9000, width: 100, height: 100 })),
    );
    view.setState({ camera: { x: 0, y: 9000, zoom: 1 } });
    const { scene, execute } = store.getState();
    execute(RemoveElementsCommand.fromScene(scene, ['far'], 'Delete'));
    controller.panBy({ x: 0, y: 10 });
    expect(camera().y).toBe(8990);
  });
});

describe('smooth movements', () => {
  let now = 0;
  let frames: FrameRequestCallback[] = [];

  beforeEach(() => {
    now = 0;
    frames = [];
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal('cancelAnimationFrame', () => (frames = []));
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /** Runs the animation to its end and calls `look` after every frame. */
  function play(look?: () => void): void {
    while (frames.length > 0) {
      now += 16;
      frames.splice(0).forEach((frame) => frame(now));
      look?.();
    }
  }

  it('leave the content in place when a panel closes, away from the edge', () => {
    const { controller, camera, cornerOnScreen } = open(notes);
    controller.panBy({ x: -300, y: 0 });
    controller.followEdge(-248);
    play();
    expect(cornerOnScreen().x).toBe(EDGE_PX.x - 300 + 248);
    controller.followEdge(248);
    play();
    expect(camera().x).toBe(300 - EDGE_PX.x);
  });

  it('take the view along when a panel moves at the edge', () => {
    const { controller, cornerOnScreen } = open(notes);
    controller.followEdge(-248);
    expect(cornerOnScreen().x).toBe(EDGE_PX.x + 248);
    play();
    expect(cornerOnScreen().x).toBe(EDGE_PX.x);
  });

  it('still end at the edge when panels move faster than the view', () => {
    const { controller, cornerOnScreen } = open(notes);
    for (const distance of [-248, 248, -248, 248]) controller.followEdge(distance);
    play();
    expect(cornerOnScreen().x).toBe(EDGE_PX.x);
  });

  it('zoom out around the corner without moving it on the way', () => {
    const { controller, camera, cornerOnScreen } = open(notes);
    controller.zoomTo(0.4);
    play(() => {
      expect(cornerOnScreen().x).toBeCloseTo(EDGE_PX.x);
      expect(cornerOnScreen().y).toBeCloseTo(EDGE_PX.y);
    });
    expect(camera().zoom).toBe(0.4);
  });

  it('glide along the edge after a flick against it', () => {
    const { controller, camera } = open(notes);
    controller.panBy({ x: 0, y: -1000 });
    const start = camera();
    controller.glide({ x: 2, y: 1 });
    play(() => expect(camera().x).toBe(-EDGE_PX.x));
    expect(start.y - camera().y).toBeGreaterThan(250);
  });

  it('bring an emptied draft back to its corner', () => {
    const { view, controller, camera } = open(createEmptyScene());
    view.setState({ camera: { x: 30, y: 20, zoom: 0.4 } });
    controller.zoomTo(1);
    play();
    expect(camera()).toEqual(cornerCamera(CORNER));
  });

  it.each([notes, createEmptyScene()])('reveal a text that is not in the scene yet', (scene) => {
    const { controller, camera } = open(scene);
    controller.reveal({ x: 3000, y: 100, width: 240, height: 28 });
    play();
    expect(camera().x).toBeLessThan(3000);
    expect(camera().x + 1000).toBeGreaterThanOrEqual(3240);
  });
});
