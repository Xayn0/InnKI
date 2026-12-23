/** Decides what a pointer that just touched the canvas is for. Pure, so the rules are testable. */
import type { ToolName } from '../../state/toolStore';

/** `navigate` is a finger gesture: pan, pinch or tap. */
export type PointerIntent =
  { kind: 'tool'; tool: ToolName } | { kind: 'navigate' } | { kind: 'ignore' };

export interface PointerDescription {
  pointerType: string;
  button: number;
  buttons: number;
  /** Contact size in CSS pixels. */
  width: number;
  height: number;
}

export interface InputMode {
  tool: ToolName;
  /** One finger draws instead of panning. */
  fingerDrawing: boolean;
  /** The space bar is held down. */
  panKeyHeld: boolean;
  /** A pen is touching the screen, hovering, or did so a moment ago. */
  penNearby: boolean;
}

const MIDDLE_BUTTON = 1;
const RIGHT_BUTTON = 2;
/**
 * Bits of `buttons` for the button on the side of a pen and for its eraser end. The eraser button
 * of pens that have two reports itself as an eraser end. What they do is what OneNote does.
 */
const SIDE_BUTTON_BIT = 2;
const ERASER_BIT = 32;
/** A contact this large is a palm or forearm, not a fingertip. */
const PALM_CONTACT_PX = 70;

export function classifyPointer(pointer: PointerDescription, mode: InputMode): PointerIntent {
  switch (pointer.pointerType) {
    case 'pen':
      if (pointer.buttons & ERASER_BIT) return { kind: 'tool', tool: 'eraser' };
      if (pointer.buttons & SIDE_BUTTON_BIT) return { kind: 'tool', tool: 'lasso' };
      return { kind: 'tool', tool: mode.panKeyHeld ? 'hand' : mode.tool };

    case 'touch':
      if (mode.penNearby || Math.max(pointer.width, pointer.height) > PALM_CONTACT_PX) {
        return { kind: 'ignore' };
      }
      // The hand tool is what a navigating finger does anyway, minus the glide after a flick.
      return mode.fingerDrawing && mode.tool !== 'hand'
        ? { kind: 'tool', tool: mode.tool }
        : { kind: 'navigate' };

    // Mouse, and drawing tablets whose driver presents itself as one.
    default:
      if (pointer.button === MIDDLE_BUTTON) return { kind: 'tool', tool: 'hand' };
      // The side button of a pen, for drivers that present the tablet as a mouse.
      if (pointer.button === RIGHT_BUTTON) return { kind: 'tool', tool: 'lasso' };
      if (pointer.button !== 0) return { kind: 'ignore' };
      return { kind: 'tool', tool: mode.panKeyHeld ? 'hand' : mode.tool };
  }
}
