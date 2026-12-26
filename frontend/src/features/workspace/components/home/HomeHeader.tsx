import { CircleUserRound, Settings } from 'lucide-react';
import { Avatar, useProfile } from '@/features/account';
import { useAuth } from '@/features/auth';
import { TimerButton } from '@/features/study';
import { Button, IconButton, SegmentedControl } from '@/shared/ui';
import { getWorkspaceAction } from '../../actions/workspaceActions';
import { goHome } from '../../state/navigation';
import { usePlaceStore, type HomeView } from '../../state/placeStore';
import { useUiStore } from '../../state/uiStore';
import { Wordmark } from '../Wordmark';

const VIEWS: ReadonlyArray<{ value: HomeView; label: string }> = [
  { value: 'notebooks', label: 'Notebooks' },
  { value: 'study', label: 'Statistics' },
];

/** As high as the header of a notebook, and with the timer in the same corner. */
export function HomeHeader() {
  const homeView = usePlaceStore((s) => s.homeView);
  const settings = getWorkspaceAction('settings');
  return (
    <header className="grid h-[calc(2.5rem+env(safe-area-inset-top))] shrink-0 grid-cols-[1fr_auto_1fr] items-center max-sm:grid-cols-[auto_1fr_auto] gap-2 border-b border-border bg-surface-sidebar pt-[env(safe-area-inset-top)] pr-[calc(0.375rem+env(safe-area-inset-right))] pl-[calc(0.875rem+env(safe-area-inset-left))] pointer-coarse:h-[calc(3rem+env(safe-area-inset-top))]">
      <Wordmark className="max-sm:[&>span]:sr-only" />
      <SegmentedControl
        label="Dashboard"
        options={VIEWS}
        value={homeView}
        onValueChange={goHome}
        // As wide as their labels, which differ a lot.
        className="justify-self-center pointer-coarse:p-0 [&>button]:flex-auto"
      />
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
