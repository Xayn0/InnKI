/** Renders whichever dialog is open. The larger ones are loaded when they are first needed. */
import { lazy, Suspense } from 'react';
import { AuthDialog } from '@/features/auth';
import { assertNever } from '@/shared/lib/assert';
import { flushSessions } from '../../sessions/sessionStore';
import { useUiStore, type WorkspaceDialog } from '../../state/uiStore';
import { DeleteDialog } from './DeleteDialog';
import { SignOutUnsavedDialog } from './SignOutUnsavedDialog';

const CommandPalette = lazy(async () => ({
  default: (await import('./CommandPalette')).CommandPalette,
}));
const QuickOpen = lazy(async () => ({ default: (await import('./QuickOpen')).QuickOpen }));
const MoveDialog = lazy(async () => ({ default: (await import('./MoveDialog')).MoveDialog }));
const NotePicker = lazy(async () => ({ default: (await import('./NotePicker')).NotePicker }));
const SettingsDialog = lazy(async () => ({
  default: (await import('../settings/SettingsDialog')).SettingsDialog,
}));

export function WorkspaceDialogs() {
  const dialog = useUiStore((s) => s.dialog);
  const closeDialog = useUiStore((s) => s.closeDialog);
  if (!dialog) return null;
  return <Suspense>{renderDialog(dialog, closeDialog)}</Suspense>;
}

function renderDialog(dialog: WorkspaceDialog, onClose: () => void) {
  switch (dialog.type) {
    case 'command-palette':
      return <CommandPalette onClose={onClose} />;
    case 'quick-open':
      return <QuickOpen onClose={onClose} />;
    case 'settings':
      return <SettingsDialog section={dialog.section} onClose={onClose} />;
    case 'sign-in':
      return <AuthDialog open onOpenChange={onClose} beforeLeaving={flushSessions} />;
    case 'sign-out-unsaved':
      return <SignOutUnsavedDialog place={dialog.place} onClose={onClose} />;
    case 'delete':
      return <DeleteDialog items={dialog.items} onClose={onClose} />;
    case 'move':
      return <MoveDialog items={dialog.items} onClose={onClose} />;
    case 'choose-note':
      return (
        <NotePicker
          notes={dialog.notes}
          // Closing first, so that the focus can go back to the question.
          onChoose={(note) => {
            onClose();
            dialog.onChoose(note);
          }}
        />
      );
    default:
      return assertNever(dialog);
  }
}
