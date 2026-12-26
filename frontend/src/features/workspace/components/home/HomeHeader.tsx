import { CircleUserRound, Settings } from 'lucide-react';
import { Avatar, useProfile } from '@/features/account';
import { useAuth } from '@/features/auth';
import { TimerButton } from '@/features/study';
import { Button, IconButton } from '@/shared/ui';
import { getWorkspaceAction } from '../../actions/workspaceActions';
import { goHome } from '../../state/navigation';
import { useUiStore } from '../../state/uiStore';
import { Wordmark } from '../Wordmark';

export function HomeHeader() {
  const settings = getWorkspaceAction('settings');
  return (
    <header className="flex h-[calc(2.75rem+env(safe-area-inset-top))] shrink-0 items-center justify-between gap-2 bg-surface pt-[env(safe-area-inset-top)] pr-[calc(0.5rem+env(safe-area-inset-right))] pl-[calc(1rem+env(safe-area-inset-left))] pointer-coarse:h-[calc(3rem+env(safe-area-inset-top))]">
      <Wordmark className="max-sm:[&>span]:sr-only" />
      <div className="flex items-center justify-end gap-1">
        <TimerButton onOpenStatistics={() => goHome('study')} />
        <IconButton label={settings.label} shortcut={settings.shortcut} onClick={settings.run}>
          <Settings />
        </IconButton>
        <AccountButton />
      </div>
    </header>
  );
}

function AccountButton() {
  const { user, isAvailable } = useAuth();
  const profile = useProfile();
  const openDialog = useUiStore((s) => s.openDialog);
  if (!user) {
    return (
      isAvailable && (
        <Button
          variant="ghost"
          size="sm"
          aria-label="Sign in"
          onClick={() => openDialog({ type: 'sign-in' })}
          className="max-sm:px-2.5"
        >
          <CircleUserRound className="size-5! sm:hidden" />
          <span className="max-sm:hidden">Sign in</span>
        </Button>
      )
    );
  }
  return (
    <IconButton
      label={`Account of ${profile?.name ?? user.email}`}
      onClick={() => openDialog({ type: 'settings', section: 'account' })}
    >
      <Avatar name={profile?.name ?? user.email} url={profile?.avatarUrl ?? null} />
    </IconButton>
  );
}
