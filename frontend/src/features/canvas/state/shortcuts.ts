/** Maps key presses to canvas actions. Pure; hooks/useCanvasKeyboard.ts carries them out. */
import type { ToolName } from './toolStore';

export type CanvasAction =
  | { kind: 'tool'; tool: ToolName }
  | {
      kind:
        | 'undo'
        | 'redo'
        | 'delete'
        | 'duplicate'
        | 'selectAll'
        | 'escape'
        | 'zoomIn'
        | 'zoomOut'
        | 'zoomReset'
        | 'zoomToFit';
    };

type KeyInput = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

/** Also shown in the toolbar's tooltips. */
export const TOOL_KEYS: Record<ToolName, string> = {
  pen: 'P',
  highlighter: 'H',
  eraser: 'E',
  lasso: 'L',
  text: 'T',
  hand: 'G',
};

const TOOL_BY_KEY = new Map(
  Object.entries(TOOL_KEYS).map(([tool, key]) => [key.toLowerCase(), tool as ToolName]),
);

const PLAIN_KEYS: Record<string, CanvasAction> = {
  delete: { kind: 'delete' },
  backspace: { kind: 'delete' },
  escape: { kind: 'escape' },
  '+': { kind: 'zoomIn' },
  '=': { kind: 'zoomIn' },
  '-': { kind: 'zoomOut' },
  '0': { kind: 'zoomReset' },
  '1': { kind: 'zoomToFit' },
};

const MOD_KEYS: Record<string, CanvasAction> = {
  z: { kind: 'undo' },
  y: { kind: 'redo' },
  a: { kind: 'selectAll' },
  d: { kind: 'duplicate' },
  '+': { kind: 'zoomIn' },
  '=': { kind: 'zoomIn' },
  '-': { kind: 'zoomOut' },
  '0': { kind: 'zoomReset' },
};

export function matchShortcut(event: KeyInput): CanvasAction | null {
  if (event.altKey) return null;
  const key = event.key.toLowerCase();
  if (event.ctrlKey || event.metaKey) {
    if (key === 'z' && event.shiftKey) return { kind: 'redo' };
    return MOD_KEYS[key] ?? null;
  }
  const tool = TOOL_BY_KEY.get(key);
  return tool ? { kind: 'tool', tool } : (PLAIN_KEYS[key] ?? null);
}
