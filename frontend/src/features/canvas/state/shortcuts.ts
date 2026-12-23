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

export const TOOL_LABELS: Record<ToolName, string> = {
  pen: 'Pen',
  highlighter: 'Highlighter',
  eraser: 'Eraser',
  lasso: 'Lasso',
  text: 'Text',
  hand: 'Hand',
};

const TOOL_NAMES = Object.keys(TOOL_KEYS) as ToolName[];

/** Everything the canvas reacts to, for the list in the settings. */
export const CANVAS_SHORTCUTS: ReadonlyArray<{ label: string; shortcut: string }> = [
  ...TOOL_NAMES.map((tool) => ({ label: TOOL_LABELS[tool], shortcut: TOOL_KEYS[tool] })),
  { label: 'Move the canvas', shortcut: 'Space' },
  { label: 'Undo', shortcut: 'Mod+Z' },
  { label: 'Redo', shortcut: 'Mod+Shift+Z' },
  { label: 'Select all', shortcut: 'Mod+A' },
  { label: 'Duplicate selection', shortcut: 'Mod+D' },
  { label: 'Delete selection', shortcut: 'Delete' },
  { label: 'Zoom in', shortcut: 'Mod++' },
  { label: 'Zoom out', shortcut: 'Mod+-' },
  { label: 'Zoom to 100%', shortcut: '0' },
  { label: 'Fit content', shortcut: '1' },
];

const TOOL_BY_KEY = new Map(TOOL_NAMES.map((tool) => [TOOL_KEYS[tool].toLowerCase(), tool]));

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
