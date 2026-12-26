import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { IconButton } from '@/shared/ui';
import { getWorkspaceAction } from '../../actions/workspaceActions';
import {
  selectIsPanelOpen,
  useIsCompactScreen,
  usePanelStore,
  type PanelName,
} from '../../state/panelStore';

interface PanelToggleProps {
  panel: PanelName;
  side: 'left' | 'right';

  children: ReactNode;
}

export function PanelToggle({ panel, side, children }: PanelToggleProps) {
  const isOpen = usePanelStore(selectIsPanelOpen(panel, useIsCompactScreen()));
  const { shortcut, run } = getWorkspaceAction(`toggle-${panel}`);
  return (
    <div
      className={cn(
        'absolute top-[env(safe-area-inset-top)] z-45 flex h-10 items-center pointer-coarse:h-12',
        side === 'left' ? 'left-[env(safe-area-inset-left)]' : 'right-[env(safe-area-inset-right)]',
      )}
    >
      <IconButton
        label={`${isOpen ? 'Hide' : 'Show'} ${panel}`}
        aria-expanded={isOpen}
        shortcut={shortcut}
        onClick={run}
        className="relative mx-1.5"
      >
        {children}
      </IconButton>
    </div>
  );
}
