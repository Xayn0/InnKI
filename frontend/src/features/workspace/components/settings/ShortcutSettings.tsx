import { CANVAS_SHORTCUTS } from '@/features/canvas';
import { Kbd } from '@/shared/ui';
import { WORKSPACE_ACTIONS } from '../../actions/workspaceActions';
import { DefinitionTable } from './DefinitionTable';

const WORKSPACE_ROWS = toRows(WORKSPACE_ACTIONS);
const CANVAS_ROWS = toRows(CANVAS_SHORTCUTS);

export function ShortcutSettings() {
  return (
    <>
      <DefinitionTable title="Workspace" rows={WORKSPACE_ROWS} />
      <DefinitionTable title="Canvas" rows={CANVAS_ROWS} />
    </>
  );
}

function toRows(actions: ReadonlyArray<{ label: string; shortcut?: string }>) {
  return actions.flatMap(({ label, shortcut }) =>
    shortcut ? [{ label, value: <Kbd shortcut={shortcut} /> }] : [],
  );
}
