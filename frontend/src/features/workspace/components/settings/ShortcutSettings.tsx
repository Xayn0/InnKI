import { Kbd } from '@/shared/ui';
import { WORKSPACE_ACTIONS } from '../../actions/workspaceActions';
import { DefinitionTable } from './DefinitionTable';

const WORKSPACE_ROWS = WORKSPACE_ACTIONS.flatMap(({ label, shortcut }) =>
  shortcut ? [{ label, value: <Kbd shortcut={shortcut} /> }] : [],
);

/** Handled by the canvas itself (see useCanvasKeyboard in features/canvas). */
const CANVAS_ROWS = [
  ['Pen', 'P'],
  ['Highlighter', 'H'],
  ['Eraser', 'E'],
  ['Select', 'L'],
  ['Text', 'T'],
  ['Move the canvas', 'Space'],
  ['Undo', 'Mod+Z'],
  ['Redo', 'Mod+Shift+Z'],
  ['Duplicate selection', 'Mod+D'],
  ['Zoom to 100%', '0'],
  ['Zoom to fit', '1'],
].map(([label = '', shortcut = '']) => ({ label, value: <Kbd shortcut={shortcut} /> }));

export function ShortcutSettings() {
  return (
    <>
      <DefinitionTable title="Workspace" rows={WORKSPACE_ROWS} />
      <DefinitionTable title="Canvas" rows={CANVAS_ROWS} />
    </>
  );
}
