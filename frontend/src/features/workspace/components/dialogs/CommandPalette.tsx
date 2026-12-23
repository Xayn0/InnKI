import { Kbd } from '@/shared/ui';
import { isActionAvailable, WORKSPACE_ACTIONS } from '../../actions/workspaceActions';
import { Palette, PaletteItem } from './Palette';

/** Everything the workspace can do, searchable by name. */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const actions = WORKSPACE_ACTIONS.filter(
    (action) => action.id !== 'command-palette' && isActionAvailable(action),
  );

  return (
    <Palette
      title="Commands"
      placeholder="Search commands"
      emptyText="No command with that name."
      onClose={onClose}
    >
      {actions.map(({ id, label, icon: Icon, shortcut, run }) => (
        <PaletteItem
          key={id}
          id={id}
          searchText={label}
          icon={<Icon />}
          detail={shortcut && <Kbd shortcut={shortcut} className="pointer-coarse:hidden" />}
          // Closing first, because the action may open a dialog of its own.
          onSelect={() => {
            onClose();
            run();
          }}
        >
          {label}
        </PaletteItem>
      ))}
    </Palette>
  );
}
