/** Bottom of the sidebar: who is signed in, where the work is saved, and the settings button. */
import { HardDrive, Settings } from 'lucide-react';
import { Avatar, useProfile } from '@/features/account';
import { useAuth } from '@/features/auth';
import { cn } from '@/shared/lib/cn';
import { IconButton } from '@/shared/ui';
import { getWorkspaceAction } from '../../actions/workspaceActions';
import { useUiStore } from '../../state/uiStore';
import { useStorageStatus } from '../useStorageStatus';

export function AccountEntry() {
  const { user, isAvailable } = useAuth();
  const profile = useProfile();
  const status = useStorageStatus();
  const openDialog = useUiStore((s) => s.openDialog);
  const settings = getWorkspaceAction('settings');

  const openAccount = () =>
    openDialog(
      user || !isAvailable ? { type: 'settings', section: 'account' } : { type: 'sign-in' },
    );

  return (
    <div className="flex shrink-0 items-center gap-1 border-t border-border p-1.5">
      <button
        type="button"
        onClick={openAccount}
        className="pressable flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-1.5 py-1 text-left hover:bg-surface-hover active:bg-surface-active pointer-coarse:min-h-11"
      >
        {user ? (
          <Avatar name={profile?.name ?? user.email} url={profile?.avatarUrl ?? null} />
        ) : (
          <span
            aria-hidden
            className="flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-active text-fg-muted"
          >
            <HardDrive className="size-3.5" />
          </span>
        )}
        <span className="min-w-0 flex-1 text-xs leading-snug">
          <span className="block truncate font-medium text-fg">
            {profile?.name ?? user?.email ?? (isAvailable ? 'Sign in to sync' : 'No account')}
          </span>
          <span
            role="status"
            className={cn('block truncate text-fg-muted', status.isFailing && 'text-danger')}
          >
            {status.label}
          </span>
        </span>
      </button>
      <IconButton label={settings.label} shortcut={settings.shortcut} onClick={settings.run}>
        <Settings />
      </IconButton>
    </div>
  );
}
