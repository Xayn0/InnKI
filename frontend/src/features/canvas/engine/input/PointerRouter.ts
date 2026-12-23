/**
 * Listens to all pointer, wheel and touch input on a canvas and sends it to the right place:
 * the active tool, the eraser, the hand, or a finger gesture that moves the camera.
 *
 * Rules worth knowing:
 *   - A pen always wins. While one is near, touches are palms and are ignored.
 *   - What the user has written is never thrown away. A finger that has started to write keeps
 *     writing, whatever else touches the screen, and a stroke the system interrupts is kept.
 *   - The eraser button of a pen erases while it is pressed, also in the middle of a stroke. The
 *     other button selects. What is selected can then be dragged without holding any button.
 *   - Two fingers that land before either has drawn anything pinch.
 *   - Tapping with two fingers undoes, with three redoes, unless a hand may just be resting.
 */
import { rectContainsPoint } from '../../model/geometry';
import type { Point } from '../../model/types';
import type { SceneStore } from '../../state/sceneStore';
import { selectionScreenRect } from '../../state/selectionBounds';
import { isStyledTool, type ToolName, type useToolStore } from '../../state/toolStore';
import type { ViewStore } from '../../state/viewStore';
import { screenToWorld } from '../../model/camera';
import type { PointerSample, Tool, ToolPointerEvent } from '../../tools/Tool';
import type { CameraController } from '../CameraController';
import { classifyPointer, type InputMode } from './classifyPointer';
import { TouchGesture, type GestureEnd } from './TouchGesture';
import { interpretWheel } from './wheel';

export interface PointerRouterOptions {
  /** The element that covers the canvas and receives its input. */
  surface: HTMLElement;
  store: SceneStore;
  view: ViewStore;
  camera: CameraController;
  settings: typeof useToolStore;
  tools: Record<ToolName, Tool>;
  /** The user touched this canvas (used to take keyboard focus). */
  onPress: () => void;
  /** A tap undid something. It is easily done by accident, so the user should be told. */
  onUndoTap: () => void;
}

/** How long after its last sign of life a pen still counts as near. */
const PEN_NEARBY_MS = 300;
/**
 * A tip can touch so lightly at first that it reports no pressure. If there is still none after
 * this long, it is an eraser button, and stays one when the pen is then pressed on the tablet.
 */
const LIGHT_TOUCH_MS = 25;
/** Going from hovering to touching can end one contact and start the next. */
const ERASER_GAP_MS = 80;
/** So soon after writing, several contacts are the writing hand and not a tap to undo. */
const RESTING_HAND_MS = 1000;
/** Tools that a finger can use by tapping, even while fingers otherwise only pan. */
const FINGER_TAP_TOOLS: readonly ToolName[] = ['lasso', 'text'];

/** Safari's proprietary pinch event, which TypeScript's DOM types do not include. */
interface SafariGestureEvent extends UIEvent {
  scale: number;
  clientX: number;
  clientY: number;
}

/** `assumed` until it is clear that this is not a tip that touches very lightly at first. */
type SilentEraser = 'assumed' | 'certain';

/** The pointer that is using a tool right now. */
interface ActivePointer {
  pointerId: number;
  pointerType: string;
  tool: Tool;
  /** Set when it erases only because it has no pressure (see detectSilentEraser). */
  silentEraser: SilentEraser | null;
  startedAt: number;
}

export class PointerRouter {
  private readonly options: PointerRouterOptions;
  private readonly listeners = new AbortController();
  private readonly unsubscribe: () => void;
  private readonly gesture = new TouchGesture();
  /** The pointer currently using a tool. */
  private active: ActivePointer | null = null;
  private panKeyHeld = false;
  private lastPenAt = -Infinity;
  private lastToolAt = -Infinity;
  private lastSilentEraserAt = -Infinity;
  /** Where the surface is on the page, refreshed at the start of each gesture. */
  private bounds: DOMRect;

  constructor(options: PointerRouterOptions) {
    this.options = options;
    this.bounds = options.surface.getBoundingClientRect();
    this.listen();
    this.unsubscribe = options.settings.subscribe(() => this.updateCursor());
    this.updateCursor();
  }

  dispose(): void {
    this.gesture.cancel();
    this.interruptTool();
    this.listeners.abort();
    this.unsubscribe();
  }

  /** While held (space bar), dragging pans with any tool. */
  setPanKey(held: boolean): void {
    if (this.panKeyHeld === held) return;
    this.panKeyHeld = held;
    this.updateCursor();
  }

  /** Drops the gesture in progress because the user asked for it (Escape). */
  cancel(): void {
    this.gesture.cancel();
    this.cancelTool();
  }

  private listen(): void {
    const { surface } = this.options;
    const { signal } = this.listeners;
    const active = { signal, passive: false };
    surface.addEventListener('pointerdown', this.onPointerDown, active);
    surface.addEventListener('pointermove', this.onPointerMove, { signal });
    surface.addEventListener('pointerup', this.onPointerUp, { signal });
    surface.addEventListener('pointercancel', this.onPointerLost, { signal });
    surface.addEventListener('lostpointercapture', this.onPointerLost, { signal });
    surface.addEventListener('wheel', this.onWheel, active);
    // The browser must neither scroll nor zoom the page, show a magnifier, nor open a menu.
    for (const type of ['touchstart', 'touchmove', 'contextmenu']) {
      surface.addEventListener(type, (event) => event.preventDefault(), active);
    }
    this.listenToSafariPinch(active);
  }

  /** On a Mac, Safari reports trackpad pinches only through these events, not as ctrl + wheel. */
  private listenToSafariPinch(options: AddEventListenerOptions): void {
    const { surface, camera } = this.options;
    let scale = 1;
    const onGesture = (event: Event) => {
      event.preventDefault();
      const pinch = event as SafariGestureEvent;
      // On iPads the fingers are already handled as pointers.
      if (event.type === 'gesturechange' && this.gesture.fingers === 0) {
        camera.zoomBy(pinch.scale / scale, this.toScreen(pinch));
      }
      scale = event.type === 'gesturestart' ? 1 : pinch.scale;
    };
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
      surface.addEventListener(type, onGesture, options);
    }
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    event.preventDefault();
    this.notePen(event);
    const intent = classifyPointer(event, this.inputMode(event));
    if (intent.kind === 'ignore' || this.isRestingHand(event)) return;

    const { surface, camera, onPress } = this.options;
    this.bounds = surface.getBoundingClientRect();
    camera.stop();
    surface.setPointerCapture(event.pointerId);

    if (event.pointerType === 'pen') this.makeWayForPen();
    if (event.pointerType === 'touch') {
      this.gesture.down(event.pointerId, this.toScreen(event), event.timeStamp);
      if (this.gesture.fingers > 1) this.cancelTool();
    }
    const isExtraFinger = this.gesture.fingers > 1;
    if (intent.kind === 'tool' && !this.active && !isExtraFinger) {
      const silentEraser = this.detectSilentEraser(event);
      const tool = this.grabsSelection(event, intent.tool) ? 'lasso' : intent.tool;
      this.startTool(event, silentEraser ? 'eraser' : tool, silentEraser);
    }
    this.updateCursor();
    onPress();
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    this.notePen(event);
    const move =
      event.pointerType === 'touch'
        ? this.gesture.move(event.pointerId, this.toScreen(event), event.timeStamp)
        : null;
    if (this.active?.pointerId === event.pointerId) {
      if (event.pointerType === 'pen') this.followPenButtons(event);
      this.active.tool.onPointerMove(this.toToolEvent(event));
    } else if (move && !this.active) {
      this.options.camera.pinch(move);
    }
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    const gestureEnd = this.gesture.up(event.pointerId, event.timeStamp);
    if (this.active?.pointerId === event.pointerId) {
      const { tool } = this.active;
      this.active = null;
      this.lastToolAt = event.timeStamp;
      tool.onPointerUp(this.toToolEvent(event));
    } else if (gestureEnd) {
      this.finishGesture(gestureEnd, event);
    }
    this.updateCursor();
  };

  /** The browser took the pointer away (system gesture, dialog, ...). */
  private readonly onPointerLost = (event: PointerEvent): void => {
    if (this.active?.pointerId === event.pointerId) {
      this.lastToolAt = event.timeStamp;
      this.interruptTool();
    }
    if (this.gesture.has(event.pointerId)) this.gesture.cancel();
  };

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.bounds = this.options.surface.getBoundingClientRect();
    const action = interpretWheel(event);
    if (action.kind === 'pan') this.options.camera.panBy(action.delta);
    else this.options.camera.zoomBy(action.factor, this.toScreen(event));
  };

  private finishGesture(end: GestureEnd, event: PointerEvent): void {
    const { camera, store, settings, tools, onUndoTap } = this.options;
    const lastWrittenAt = Math.max(this.lastPenAt, this.lastToolAt);
    const mayBeHand = event.timeStamp - lastWrittenAt < RESTING_HAND_MS;
    if (end.kind === 'release') {
      camera.glide(end.velocity);
    } else if (end.fingers > 1 && mayBeHand) {
      return;
    } else if (end.fingers === 2) {
      if (!store.getState().canUndo) return;
      store.getState().undo();
      onUndoTap();
    } else if (end.fingers === 3) {
      store.getState().redo();
    } else if (end.fingers === 1 && FINGER_TAP_TOOLS.includes(settings.getState().tool)) {
      const tool = tools[settings.getState().tool];
      const tap = this.toToolEvent(event);
      tool.onPointerDown(tap);
      tool.onPointerUp(tap);
    }
  }

  private startTool(
    event: PointerEvent,
    name: ToolName,
    silentEraser: SilentEraser | null = null,
  ): void {
    const { pointerId, pointerType } = event;
    const tool = this.options.tools[name];
    this.active = {
      pointerId,
      pointerType,
      tool,
      silentEraser,
      startedAt: event.timeStamp,
    };
    tool.onPointerDown(this.toToolEvent(event));
  }

  /**
   * The eraser button of some pens, such as XP-Pen's, does not reach the browser as one. While it
   * is held, a pen that only hovers already counts as touching, with no pressure at all. That is
   * impossible when writing.
   */
  private detectSilentEraser(event: PointerEvent): SilentEraser | null {
    const isPlainTip = event.pointerType === 'pen' && event.buttons === 1;
    if (!isPlainTip || !this.options.settings.getState().penHasPressure) return null;
    if (event.timeStamp - this.lastSilentEraserAt < ERASER_GAP_MS) return 'certain';
    return event.pressure === 0 ? 'assumed' : null;
  }

  /** Pressing on the selection means to move it, even while the pen is set to write. */
  private grabsSelection(event: PointerEvent, tool: ToolName): boolean {
    if (!isStyledTool(tool)) return false;
    const box = selectionScreenRect(this.options.store, this.options.view);
    return box !== null && rectContainsPoint(box, this.toScreen(event));
  }

  /** Changes to the eraser and back when its button is pressed or released during a stroke. */
  private followPenButtons(event: PointerEvent): void {
    const { tools } = this.options;
    const intent = classifyPointer(event, this.inputMode(event));
    if (!this.active || intent.kind !== 'tool') return;
    if (this.active.silentEraser) {
      const contactMs = event.timeStamp - this.active.startedAt;
      if (contactMs >= LIGHT_TOUCH_MS) this.active.silentEraser = 'certain';
      if (this.active.silentEraser === 'certain') this.lastSilentEraserAt = event.timeStamp;
      if (this.active.silentEraser === 'certain' || event.pressure === 0) return;
      // It is a tip after all. Nothing must be erased.
      this.cancelTool();
    } else {
      const isErasing = this.active.tool === tools.eraser;
      if (isErasing === (intent.tool === 'eraser')) return;
      this.interruptTool();
    }
    this.startTool(event, intent.tool);
    this.updateCursor();
  }

  /** A finger that is writing goes on; another contact is then the hand that holds it. */
  private isRestingHand(event: PointerEvent): boolean {
    const isFingerWriting = this.active?.pointerType === 'touch' && this.gesture.isMoving;
    return event.pointerType === 'touch' && isFingerWriting;
  }

  /** The palm often lands before the pen does; whatever it started is not meant. */
  private makeWayForPen(): void {
    this.gesture.cancel();
    // A pen still writing here means that its release got lost, so that stroke is complete.
    if (this.active?.pointerType === 'pen') this.interruptTool();
    else this.cancelTool();
  }

  /** Ends the tool's gesture and keeps what it has made so far. */
  private interruptTool(): void {
    const tool = this.active?.tool;
    if (!tool?.onPointerInterrupted) return this.cancelTool();
    this.active = null;
    tool.onPointerInterrupted();
    this.updateCursor();
  }

  private cancelTool(): void {
    this.active?.tool.onPointerCancel();
    this.active = null;
    this.updateCursor();
  }

  /** Any sign of a pen, including hovering, means a hand may be resting on the screen. */
  private notePen(event: PointerEvent): void {
    if (event.pointerType !== 'pen') return;
    this.lastPenAt = event.timeStamp;
    this.options.settings.getState().notePen(event.pressure);
  }

  private inputMode(event: PointerEvent): InputMode {
    const { tool, fingerDrawing } = this.options.settings.getState();
    const penNearby =
      this.active?.pointerType === 'pen' || event.timeStamp - this.lastPenAt < PEN_NEARBY_MS;
    return { tool, fingerDrawing, penNearby, panKeyHeld: this.panKeyHeld };
  }

  private updateCursor(): void {
    const { surface, settings, tools } = this.options;
    const tool = this.active?.tool ?? tools[this.panKeyHeld ? 'hand' : settings.getState().tool];
    const isDraggingPaper = this.active?.tool === tools.hand;
    surface.style.cursor = isDraggingPaper ? 'grabbing' : tool.cursor;
  }

  private toToolEvent(event: PointerEvent): ToolPointerEvent {
    const { camera } = this.options.view.getState();
    const toSample = (source: PointerEvent): PointerSample => {
      const screen = this.toScreen(source);
      return {
        screen,
        world: screenToWorld(camera, screen),
        pressure: source.pressure,
        time: source.timeStamp,
      };
    };
    // Missing in some browsers and on insecure origins; empty for events that were not merged.
    const coalesced = event.getCoalescedEvents?.() ?? [];
    const samples = (coalesced.length > 0 ? coalesced : [event]).map(toSample);
    return {
      pointerType:
        event.pointerType === 'pen' || event.pointerType === 'touch' ? event.pointerType : 'mouse',
      current: samples.at(-1) ?? toSample(event),
      samples,
    };
  }

  private toScreen(source: { clientX: number; clientY: number }): Point {
    return { x: source.clientX - this.bounds.left, y: source.clientY - this.bounds.top };
  }
}
