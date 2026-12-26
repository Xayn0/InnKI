import { FileUp } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
} from '@/shared/ui';
import {
  getWorkspaceAction,
  isActionAvailable,
  type WorkspaceActionId,
} from '../../actions/workspaceActions';

const ACTIONS: WorkspaceActionId[] = ['upload-pdf', 'import-onenote', 'open-file'];

export function AddFilesMenu() {
  const actions = ACTIONS.map(getWorkspaceAction).filter(isActionAvailable);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label="Add files" size="sm">
          <FileUp />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {actions.map(({ id, label, icon: Icon, run }) => (
          <DropdownMenuItem key={id} icon={<Icon />} onSelect={run}>
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
