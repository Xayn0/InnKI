import type { ToolName } from '../../state/toolStore';

export type PointerIntent =
  { kind: 'tool'; tool: ToolName } | { kind: 'navigate' } | { kind: 'ignore' };

export interface PointerDescription {
  pointerType: string;
  button: number;
  buttons: number;

  width: number;
  height: number;
}

export interface InputMode {
  tool: ToolName;

  fingerDrawing: boolean;

  panKeyHeld: boolean;

  penNearby: boolean;
}

const MIDDLE_BUTTON = 1;
const RIGHT_BUTTON = 2;

const SIDE_BUTTON_BIT = 2;
const ERASER_BIT = 32;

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

      return mode.fingerDrawing && mode.tool !== 'hand'
        ? { kind: 'tool', tool: mode.tool }
        : { kind: 'navigate' };

    default:
      if (pointer.button === MIDDLE_BUTTON) return { kind: 'tool', tool: 'hand' };

      if (pointer.button === RIGHT_BUTTON) return { kind: 'tool', tool: 'lasso' };
      if (pointer.button !== 0) return { kind: 'ignore' };
      return { kind: 'tool', tool: mode.panKeyHeld ? 'hand' : mode.tool };
  }
}
